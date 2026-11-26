/**
 * A real Postgres on this machine, without Docker (ADR 0016). Used by the
 * integration tests, the smoke suite and `pnpm dev`. Never part of a deployment.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localDatabaseUrl, localDev, type AppEnv } from '@studio/config/env';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { migrateAndMark } from '../migrations.ts';

export interface LocalPostgresOptions {
  /** The environment the database is marked as. */
  environment: AppEnv;
  /** Keep data here between runs. Omit for a throwaway directory that is deleted on stop. */
  dataDir?: string;
  /** Omit to use any free port. */
  port?: number;
  database?: string;
  log?: (line: string) => void;
}

export interface LocalPostgres {
  readonly port: number;
  /** Connects as `app_user`: what the application uses. */
  readonly appUrl: string;
  /** Connects as `migrator`: what the pipeline uses. */
  readonly migratorUrl: string;
  /** Connects as the superuser. For tests that inspect the catalogue. */
  readonly superuserUrl: string;
  stop(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, localDev.host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => {
        resolve(port);
      });
    });
  });
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => {
      resolve(false);
    });
    probe.listen(port, localDev.host, () => {
      probe.close(() => {
        resolve(true);
      });
    });
  });
}

/**
 * Fails with a clear message when a fixed port is taken, instead of connecting
 * to whatever holds it. A server that was stopped a moment ago still holds its
 * port for a little while, so this looks again for a few seconds before giving up:
 * one run of the suite can then follow straight after another.
 */
async function assertPortFree(port: number, patienceMs = 10_000): Promise<void> {
  const deadline = Date.now() + patienceMs;
  let free = await isPortFree(port);
  while (!free && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    free = await isPortFree(port);
  }
  if (!free) {
    throw new Error(`Port ${port} is already in use, so the local Postgres cannot start there.`);
  }
}

function isPostgres(pid: number): boolean {
  try {
    const listing =
      process.platform === 'win32'
        ? execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
            encoding: 'utf8',
          })
        : execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' });
    return listing.toLowerCase().includes('postgres');
  } catch {
    return false;
  }
}

/**
 * Clears a data directory that a killed run left behind. If its server is still
 * running it is stopped first, but only after checking that the recorded process
 * really is a Postgres: a stale file may name a process id that now belongs to
 * something else.
 */
export async function removeDataDir(dataDir: string): Promise<void> {
  const pid = serverPidOf(dataDir);
  if (pid !== undefined) {
    if (isPostgres(pid)) {
      try {
        process.kill(pid);
      } catch {
        // Already gone.
      }
    }
    stopOrphanedHelpers(pid);
  }
  await removeFolder(dataDir);
}

/** The process id of the server that runs on a data directory, from the file the server keeps there. */
function serverPidOf(dataDir: string): number | undefined {
  const pidFile = join(dataDir, 'postmaster.pid');
  if (!existsSync(pidFile)) return undefined;
  // The first line of the file is the server's process id.
  const pid = Number.parseInt(readFileSync(pidFile, 'utf8'), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

/**
 * Removes a data directory, and waits for it. On Windows a folder cannot go
 * while a process still holds a file in it, and a stopped server's last
 * processes need a moment to end, longer on a busy machine: up to eleven
 * seconds are allowed, in steps that grow.
 */
const removeFolder = (dataDir: string): Promise<void> =>
  rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

/**
 * On Windows, a server that was killed can leave a helper process behind (an
 * "io worker" was seen to survive), and that helper still holds the server's
 * port, so the next start fails. Such helpers are found by the parent they
 * name, which is the server's id from its own file, and by being a Postgres.
 * Elsewhere the helpers end by themselves when their server is gone.
 */
function stopOrphanedHelpers(serverPid: number): void {
  if (process.platform !== 'win32') return;
  const command =
    `Get-CimInstance Win32_Process -Filter "ParentProcessId=${serverPid} and Name='postgres.exe'" | ` +
    'ForEach-Object { Stop-Process -Id $_.ProcessId -Force }';
  try {
    execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], {
      stdio: 'ignore',
    });
  } catch {
    // Nothing was left to stop.
  }
}

/**
 * What an operator does once per environment, before the first migration:
 * create the two roles and a database owned by `migrator`.
 */
async function provision(superuserUrl: string, database: string): Promise<void> {
  const client = new pg.Client({ connectionString: superuserUrl });
  await client.connect();
  try {
    for (const role of [localDev.migrator, localDev.appUser]) {
      await client.query(
        `create role ${pg.escapeIdentifier(role.name)} login password ${pg.escapeLiteral(role.password)}`,
      );
    }
    await client.query(
      `create database ${pg.escapeIdentifier(database)} owner ${pg.escapeIdentifier(localDev.migrator.name)}`,
    );
  } finally {
    await client.end();
  }
}

export async function startLocalPostgres(options: LocalPostgresOptions): Promise<LocalPostgres> {
  const throwaway = options.dataDir === undefined;
  const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), 'studio-postgres-')));
  if (options.port !== undefined) await assertPortFree(options.port);
  const port = options.port ?? (await freePort());
  const database = options.database ?? localDev.database;
  const log = options.log ?? (() => undefined);
  const firstStart = !existsSync(join(dataDir, 'PG_VERSION'));

  const server = new EmbeddedPostgres({
    databaseDir: dataDir,
    port,
    user: localDev.superuser.name,
    password: localDev.superuser.password,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: log,
    onError: (error) => {
      log(String(error));
    },
  });

  if (firstStart) await server.initialise();
  await server.start();

  const superuserUrl = localDatabaseUrl(localDev.superuser, { port, database });
  const migratorUrl = localDatabaseUrl(localDev.migrator, { port, database });
  const appUrl = localDatabaseUrl(localDev.appUser, { port, database });

  try {
    if (firstStart) {
      await provision(
        localDatabaseUrl(localDev.superuser, { port, database: 'postgres' }),
        database,
      );
    }
    await migrateAndMark(migratorUrl, options.environment);
  } catch (error) {
    await server.stop();
    throw error;
  }

  return {
    port,
    appUrl,
    migratorUrl,
    superuserUrl,
    async stop() {
      // Read before the server stops: it removes its own file on the way out.
      const pid = serverPidOf(dataDir);
      await server.stop();
      // A helper that outlives its server holds the port and the folder. After a
      // run in which every test had passed, such a helper once kept the folder
      // from being removed, and the run was reported as failed.
      if (pid !== undefined) stopOrphanedHelpers(pid);
      if (throwaway) await removeFolder(dataDir);
    },
  };
}
