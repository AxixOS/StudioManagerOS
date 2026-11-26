/**
 * The three programs that stand in for hosted services on this machine
 * (ADR 0016): Mailpit catches email, the Inngest dev server is the job system,
 * and the jobs app runs the functions.
 */
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { startProcess, type ManagedProcess } from './processes.ts';

const require = createRequire(import.meta.url);
const jobsDir = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';

type Log = (line: string) => void;

/** Finds the Mailpit program: `MAILPIT_BIN`, then the PATH, then where winget puts it. */
export function findMailpit(): string {
  const named = process.env.MAILPIT_BIN;
  if (named !== undefined && existsSync(named)) return named;

  const lookup = spawnSync(windows ? 'where' : 'which', ['mailpit'], { encoding: 'utf8' });
  const onPath = lookup.status === 0 ? lookup.stdout.split(/\r?\n/)[0]?.trim() : undefined;
  if (onPath !== undefined && onPath !== '') return onPath;

  const packages = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages');
  if (windows && existsSync(packages)) {
    for (const folder of readdirSync(packages)) {
      const candidate = join(packages, folder, 'mailpit.exe');
      if (folder.startsWith('axllent.mailpit') && existsSync(candidate)) return candidate;
    }
  }
  throw new Error(
    'Mailpit is not installed. On Windows: winget install axllent.mailpit. ' +
      'Elsewhere: https://mailpit.axllent.org/docs/install/. Or set MAILPIT_BIN to the program.',
  );
}

export interface MailpitOptions {
  /** The web interface and the API. */
  httpPort: number;
  /** Mailpit always opens an SMTP port. Nothing here uses it. */
  smtpPort: number;
  log?: Log;
}

export function startMailpit(options: MailpitOptions): Promise<ManagedProcess> {
  return startProcess({
    name: 'mailpit',
    command: findMailpit(),
    args: [
      '--listen',
      `127.0.0.1:${options.httpPort}`,
      '--smtp',
      `127.0.0.1:${options.smtpPort}`,
      '--disable-version-check',
    ],
    readyUrl: `http://127.0.0.1:${options.httpPort}/readyz`,
    ...(options.log === undefined ? {} : { log: options.log }),
  });
}

export interface InngestOptions {
  port: number;
  /** Where the jobs app serves its functions. */
  jobsUrl: string;
  /**
   * The dev server opens three more ports for a worker mode this project does
   * not use. They are derived from `port`, so two dev servers can run side by side.
   */
  log?: Log;
}

export function startInngestDevServer(options: InngestOptions): Promise<ManagedProcess> {
  const cli = dirname(require.resolve('inngest-cli/package.json'));
  return startProcess({
    name: 'inngest',
    command: join(cli, 'bin', windows ? 'inngest.exe' : 'inngest'),
    args: [
      'dev',
      '--host',
      '127.0.0.1',
      '--port',
      String(options.port),
      '--no-discovery',
      '--sdk-url',
      `${options.jobsUrl}/api/inngest`,
      '--connect-gateway-port',
      String(options.port + 1),
      '--connect-gateway-grpc-port',
      String(options.port + 2),
      '--connect-executor-grpc-port',
      String(options.port + 3),
      '--log-level',
      'warn',
    ],
    readyUrl: `http://127.0.0.1:${options.port}/health`,
    ...(options.log === undefined ? {} : { log: options.log }),
  });
}

export interface JobsOptions {
  port: number;
  /** The environment of the jobs app: at least APP_ENV and DATABASE_URL. */
  env: Record<string, string>;
  /** Restart on file changes. For `pnpm dev`. */
  watch?: boolean;
  /**
   * A file of `NAME=value` lines that Node reads into the app's environment
   * if it exists. For keys a developer adds on this machine, such as a model
   * key for a real run. Nothing here opens it: Node does.
   */
  envFile?: string;
  timeoutMs?: number;
  log?: Log;
}

/** Runs the jobs app through tsx, because its email templates are JSX (ADR 0028). */
export function startJobsApp(options: JobsOptions): Promise<ManagedProcess> {
  const tsx = require.resolve('tsx/cli');
  return startProcess({
    name: 'jobs',
    command: process.execPath,
    args: [
      ...(options.envFile === undefined ? [] : [`--env-file-if-exists=${options.envFile}`]),
      tsx,
      ...(options.watch === true ? ['watch'] : []),
      'src/server.ts',
    ],
    cwd: jobsDir,
    env: { ...options.env, JOBS_PORT: String(options.port) },
    readyUrl: `http://127.0.0.1:${options.port}/healthz`,
    // The environment guard's own words. Restarting on changes, the app would sit there refused.
    failsWhen: /Refusing to start/,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.log === undefined ? {} : { log: options.log }),
  });
}

/**
 * Brings the demo studios up to date (`demo-studios.ts`) and resolves with its
 * exit code. It runs once and ends; it is not one of the stack's programs.
 */
export function updateDemoStudios(options: { log?: Log } = {}): Promise<number> {
  const tsx = require.resolve('tsx/cli');
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [tsx, 'local/demo-studios.ts'], {
      cwd: jobsDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const onOutput = (chunk: Buffer): void => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line.trim() !== '') options.log?.(`[demo] ${line}`);
      }
    };
    child.stdout.on('data', onOutput);
    child.stderr.on('data', onOutput);
    child.once('error', () => {
      resolve(1);
    });
    child.once('exit', (code) => {
      resolve(code ?? 1);
    });
  });
}
