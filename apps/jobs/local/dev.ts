// `pnpm dev`: the job system on this machine. Mailpit, the jobs app (restarting
// on changes) and the Inngest dev server, next to the database and the web app
// that their own packages start.
import { fileURLToPath } from 'node:url';
import { localDev } from '@studio/config/env';
import { startFixtureSites } from './fixtures/server.ts';
import { FIXTURE_SITES } from './fixtures/sites.ts';
import { startInngestDevServer, startJobsApp, startMailpit, updateDemoStudios } from './stack.ts';
import type { ManagedProcess } from './processes.ts';

const log = (line: string): void => {
  console.log(line);
};

/** Keys a developer adds on this machine (a model key, a Places key). Git ignores it; Node reads it. */
const envFile = fileURLToPath(new URL('../../../.env.local', import.meta.url));

const started: ManagedProcess[] = [];
let fixtures: Awaited<ReturnType<typeof startFixtureSites>> | undefined;
const stop = (): void => {
  for (const program of started.reverse()) program.stop();
  void fixtures?.stop();
  process.exit(0);
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  const mailpitPort = Number(new URL(localDev.mailpitUrl).port);
  started.push(await startMailpit({ httpPort: mailpitPort, smtpPort: 1025, log }));
  // Invented websites, so onboarding can be tried without reading anybody's real one.
  fixtures = await startFixtureSites({
    port: localDev.fixturesPort,
    stripeWebhookUrl: `http://127.0.0.1:${String(localDev.jobsPort)}/webhooks/stripe`,
  });
  // The jobs app waits for the database that `@studio/db`'s dev script is starting.
  started.push(
    await startJobsApp({
      port: localDev.jobsPort,
      // The reader may fetch the fixture sites, and asks their stand-in for a Google rating
      // unless a real Places key is in the environment.
      env: fixtures.env,
      envFile,
      watch: true,
      timeoutMs: 120_000,
      log,
    }),
  );
  started.push(
    await startInngestDevServer({
      port: Number(new URL(localDev.inngestUrl).port),
      jobsUrl: `http://127.0.0.1:${localDev.jobsPort}`,
      log,
    }),
  );
  console.log(
    `Job system is ready. Caught email: ${localDev.mailpitUrl}  ·  Job runs: ${localDev.inngestUrl}`,
  );
  console.log('Websites to try onboarding on (all invented):');
  for (const [name, site] of Object.entries(FIXTURE_SITES)) {
    console.log(`  http://${name}.localhost:${String(fixtures.port)}/  ${site.about}`);
  }
  // Last, and not part of the stack: new demo wording, and the sample photographs if this machine has them.
  void updateDemoStudios({ log }).then((code) => {
    if (code !== 0) log('[demo] The demo studios could not be brought up to date.');
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  for (const program of started) program.stop();
  process.exit(1);
}
