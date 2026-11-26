// The jobs app as its own server: on this machine and in the smoke suite.
// A deployment serves the same `createApp()` through the host's adapter instead.
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { createContainer } from './container.ts';

const container = createContainer();
const port = container.env.JOBS_PORT;
if (port === undefined) {
  throw new Error('JOBS_PORT is not set, so the jobs app does not know where to listen.');
}

// Said at the start, in words: whether a run on this machine costs money and asks Google.
// The names of the settings decide it. No key is ever printed.
const { env } = container;
const model = env.AI_MODEL === 'anthropic' ? 'the real model' : 'the stand-in';
const ratings =
  env.GOOGLE_PLACES_API_KEY !== undefined
    ? 'Google'
    : env.PLACES_URL !== undefined
      ? 'the stand-in'
      : 'nobody';
const calendars =
  env.GOOGLE_CALENDAR_URL !== undefined
    ? 'the stand-in'
    : env.GOOGLE_CLIENT_ID !== undefined
      ? 'Google'
      : 'nobody';
// Which Stripe takes payments (ADR 0051): never a key, only where it is.
const payments =
  container.stripe === null
    ? 'nobody'
    : env.STRIPE_API_URL !== undefined
      ? 'the stand-in'
      : env.APP_ENV === 'production'
        ? 'Stripe'
        : 'Stripe test mode';
// Which lab prints (ADR 0055): only where it is.
const prints =
  env.WHCC_API_URL === undefined
    ? 'nobody'
    : new URL(env.WHCC_API_URL).hostname.endsWith('.localhost')
      ? 'the stand-in'
      : 'WHCC';

const hostname = env.JOBS_HOST;
const server = serve({ fetch: createApp(container).fetch, port, hostname }, () => {
  console.log(
    `Jobs app is ready on http://${hostname}:${port} ` +
      `(${env.APP_ENV}, email via ${container.transport.kind}, ` +
      `model: ${model}, ratings from: ${ratings}, calendars from: ${calendars}, payments by: ${payments}, prints by: ${prints}).`,
  );
});

const stop = (): void => {
  server.close();
  void container.db.close().finally(() => process.exit(0));
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
