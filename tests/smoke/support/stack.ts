/**
 * The whole application stack for the smoke suite, as one process tree
 * (ADR 0016). Playwright starts this, waits for /healthz, and kills the tree
 * when the run ends.
 *
 *   Mailpit                         one mail catcher
 *   fixture websites                invented sites for the reader, and a stand-in for Google Places
 *   test environment                Postgres, object store, jobs app, job dev server, web app
 *   preview environment             the same again, with APP_ENV=preview
 *
 * Each Postgres is fresh: migrated from zero and seeded with the two demo
 * studios. Each object store starts empty. The web app is the production build
 * (`next start`).
 */
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase } from '@studio/db';
import {
  removeDataDir,
  seedDemoStudios,
  startLocalPostgres,
  type LocalPostgres,
} from '@studio/db/local';
import {
  startFixtureSites,
  startInngestDevServer,
  startJobsApp,
  startMailpit,
  startProcess,
  type FixtureSites,
  type ManagedProcess,
} from '@studio/jobs/local';
import { startLocalStore, type LocalStore } from '@studio/storage/local';
import { makeOldSystem, NO_PRIVATE_PART, PACK_DIR } from './migration.ts';
import { MAILPIT_URL, SMOKE, type SmokeEnvironment } from './ports.ts';

const webDir = fileURLToPath(new URL('../../../apps/web/', import.meta.url));
const nextBin = createRequire(join(webDir, 'package.json')).resolve('next/dist/bin/next');

const verbose = process.env.SMOKE_VERBOSE !== undefined;
const log = verbose
  ? (line: string): void => {
      console.log(line);
    }
  : undefined;
const withLog = log === undefined ? {} : { log };

const programs: ManagedProcess[] = [];
const databases: LocalPostgres[] = [];
const stores: LocalStore[] = [];
let fixtures: FixtureSites | undefined;

/**
 * An empty object store for one environment. Only that environment's admin may
 * upload to it from a browser. The preview gets a key pair of its own, as a
 * deployed one has: the fixed local pair is refused outside development and test.
 */
async function startStore(config: SmokeEnvironment): Promise<LocalStore> {
  const dataDir = join(tmpdir(), `studio-smoke-storage-${config.name}`);
  await rm(dataDir, { recursive: true, force: true });
  const store = await startLocalStore({
    environment: config.name,
    port: config.storagePort,
    dataDir,
    allowedOrigins: [`http://localhost:${config.webPort}`],
    ...(config.name === 'preview'
      ? {
          credentials: {
            accessKeyId: 'smoke-preview',
            secretAccessKey: randomBytes(24).toString('hex'),
          },
        }
      : {}),
  });
  stores.push(store);
  return store;
}

/** A fresh database: migrated from zero, marked with its environment, seeded with the demo studios. */
/** Where the jobs app of the test environment reads the invented old system and its files. */
let oldSystem: { url: string; env: Record<string, string> } | undefined;

async function startDatabase(config: SmokeEnvironment): Promise<LocalPostgres> {
  const dataDir = join(tmpdir(), `studio-smoke-postgres-${config.name}`);
  // The previous run was killed, not stopped. Clear what it left behind.
  await removeDataDir(dataDir);
  const postgres = await startLocalPostgres({
    environment: config.name,
    dataDir,
    port: config.postgresPort,
  });
  databases.push(postgres);

  const db = connectDatabase({ url: postgres.appUrl, environment: config.name });
  try {
    await seedDemoStudios(db);
  } finally {
    await db.close();
  }
  return postgres;
}

async function startApplication(
  config: SmokeEnvironment,
  postgres: LocalPostgres,
  store: LocalStore,
): Promise<void> {
  const env: Record<string, string> = {
    ...store.env,
    NODE_ENV: 'production',
    APP_ENV: config.name,
    SIDE_EFFECTS: 'sandbox',
    DATABASE_URL: postgres.appUrl,
    APP_URL: `http://localhost:${config.webPort}`,
    INNGEST_BASE_URL: `http://127.0.0.1:${config.inngestPort}`,
    ...(config.name === 'test'
      ? // Only the test environment knows where the mail catcher is, and may read the fixture
        // websites: a preview reaches public addresses only, as a deployed one does.
        // The print lab's stand-in sends its events to the jobs app here (ADR 0055).
        {
          MAILPIT_URL,
          ...fixtures?.env,
          JOBS_PUBLIC_URL: `http://127.0.0.1:${String(config.jobsPort)}`,
          ...(oldSystem === undefined
            ? {}
            : {
                ...oldSystem.env,
                MIGRATION_SOURCE_URL: oldSystem.url,
                MIGRATION_PACK_DIR: PACK_DIR,
                MIGRATION_PRIVATE_DIR: NO_PRIVATE_PART,
              }),
        }
      : // A preview has no local defaults: it must name everything, as a deployed one does.
        {
          AUTH_SECRET: randomBytes(32).toString('hex'),
          SITES_DOMAIN: 'localhost',
          EMAIL_FROM: 'no-reply@preview.localhost',
        }),
  };

  // Two minutes, as in `pnpm dev`. The jobs app is TypeScript run as it is: it usually
  // answers five seconds after its database, and once took more than a minute when it was
  // started straight after a production build on a machine that was recording its screen.
  programs.push(await startJobsApp({ port: config.jobsPort, env, timeoutMs: 120_000, ...withLog }));
  programs.push(
    await startInngestDevServer({
      port: config.inngestPort,
      jobsUrl: `http://127.0.0.1:${config.jobsPort}`,
      ...withLog,
    }),
  );
  programs.push(
    await startProcess({
      name: `web:${config.name}`,
      command: process.execPath,
      args: [nextBin, 'start', '--port', String(config.webPort)],
      cwd: webDir,
      env,
      readyUrl: `http://localhost:${config.webPort}/healthz`,
      timeoutMs: 120_000,
      ...withLog,
    }),
  );
}

async function shutDown(code: number): Promise<never> {
  for (const program of programs.reverse()) program.stop();
  await Promise.allSettled([
    ...databases.map((database) => database.stop()),
    ...stores.map((store) => store.stop()),
    ...(fixtures === undefined ? [] : [fixtures.stop()]),
  ]);
  process.exit(code);
}
process.once('SIGINT', () => void shutDown(0));
process.once('SIGTERM', () => void shutDown(0));

try {
  programs.push(
    await startMailpit({
      httpPort: SMOKE.mailpitPort,
      smtpPort: SMOKE.mailpitSmtpPort,
      ...withLog,
    }),
  );
  fixtures = await startFixtureSites({
    port: SMOKE.fixturesPort,
    // Payments are tried in the test environment only: a preview reaches no stand-in.
    stripeWebhookUrl: `http://127.0.0.1:${String(SMOKE.test.jobsPort)}/webhooks/stripe`,
  });
  // One database at a time: two Postgres servers initialising at once trip over each other.
  const previewDatabase = await startDatabase(SMOKE.preview);
  const testDatabase = await startDatabase(SMOKE.test);
  const [previewStore, testStore] = await Promise.all([
    startStore(SMOKE.preview),
    startStore(SMOKE.test),
  ]);
  // The invented old system a studio moves from (ADR 0062): its database beside the platform's,
  // its photographs in the test environment's store.
  oldSystem = await makeOldSystem(testDatabase.superuserUrl, testStore.env);
  // The applications side by side: each has its own ports.
  await Promise.all([
    startApplication(SMOKE.preview, previewDatabase, previewStore),
    startApplication(SMOKE.test, testDatabase, testStore),
  ]);
  console.log('Smoke stack is ready: test and preview environments, one mail catcher.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  await shutDown(1);
}
