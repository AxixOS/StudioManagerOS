/**
 * Fixed ports for the smoke stack, away from the development ones (3000, 3010,
 * 8025, 8288, 25429 and 25439), so the suite can run while `pnpm dev` is up. Every
 * port is below 32768: higher ones are handed out at random to other programs,
 * and one of those once took a port this suite expected to be free.
 *
 * The suite runs the application twice: as `test`, where email is caught by
 * Mailpit, and as `preview`, where email must stay in the sandbox table
 * (non-negotiable 5). Each has its own database, object store, jobs app and
 * job dev server.
 */
export interface SmokeEnvironment {
  name: 'test' | 'preview';
  webPort: number;
  jobsPort: number;
  postgresPort: number;
  /** The local object store that stands in for the hosted one. */
  storagePort: number;
  /** The Inngest dev server also takes the three ports after this one. */
  inngestPort: number;
}

export const SMOKE = {
  /** One mail catcher for the whole suite. The preview stack is never told about it. */
  mailpitPort: 8125,
  mailpitSmtpPort: 1125,
  /** Invented websites for the reader, e.g. `http://lichtwerk.localhost:3120`. Test environment only. */
  fixturesPort: 3120,
  test: {
    name: 'test',
    webPort: 3100,
    jobsPort: 3110,
    postgresPort: 25431,
    storagePort: 25441,
    inngestPort: 8300,
  },
  preview: {
    name: 'preview',
    webPort: 3101,
    jobsPort: 3111,
    postgresPort: 25432,
    storagePort: 25442,
    inngestPort: 8310,
  },
} as const satisfies {
  mailpitPort: number;
  mailpitSmtpPort: number;
  fixturesPort: number;
  test: SmokeEnvironment;
  preview: SmokeEnvironment;
};

/** `localhost`, not 127.0.0.1: passkeys need a host name. */
export const SMOKE_BASE_URL = `http://localhost:${SMOKE.test.webPort}`;
export const PREVIEW_BASE_URL = `http://localhost:${SMOKE.preview.webPort}`;
export const MAILPIT_URL = `http://127.0.0.1:${SMOKE.mailpitPort}`;
/** The address of one of the fixture websites the reader can read. */
export const fixtureSite = (name: string): string =>
  `http://${name}.localhost:${String(SMOKE.fixturesPort)}/`;
