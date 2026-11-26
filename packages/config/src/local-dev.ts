/**
 * Fixed settings for the stack that runs on a developer's machine: the throwaway
 * Postgres, the mail catcher and the job dev server. These are NOT secrets:
 * everything listens on 127.0.0.1 only and holds fake seeded data.
 * Real environments get their values from the host's secret store.
 */
export const localDev = {
  host: '127.0.0.1',
  /** Below 32768 on purpose: higher ports are handed out at random to other programs. */
  port: 25429,
  database: 'studio_dev',
  superuser: { name: 'postgres', password: 'local-dev-only' },
  migrator: { name: 'migrator', password: 'local-dev-only' },
  appUser: { name: 'app_user', password: 'local-dev-only' },
  /** `localhost`, not 127.0.0.1: passkeys need a host name. */
  appUrl: 'http://localhost:3000',
  sitesDomain: 'localhost',
  emailFrom: 'no-reply@app.localhost',
  jobsPort: 3010,
  /** Invented websites for the reader to read, e.g. `http://lichtwerk.localhost:3020`. */
  fixturesPort: 3020,
  /** Mailpit's web interface and API. Its SMTP port is not used. */
  mailpitUrl: 'http://127.0.0.1:8025',
  inngestUrl: 'http://127.0.0.1:8288',
  /** The local object store (ADR 0032). Like the database's, its credentials are not secrets. */
  storage: {
    port: 25439,
    region: 'auto',
    accessKeyId: 'local-dev-only',
    secretAccessKey: 'local-dev-only-not-a-secret',
  },
  /**
   * What the jobs app and the stand-in for Stripe share (ADR 0051). The stand-in
   * accepts this key and nothing else, and signs its events with this secret.
   * Neither opens anything at Stripe.
   */
  stripe: {
    secretKey: 'sk_test_local-stand-in-not-a-secret',
    webhookSecret: 'whsec_local-stand-in-not-a-secret',
  },
  /**
   * Studio email on this machine (ADR 0059): replies are written to this domain,
   * and the test posts them to the inbound webhook signed with this secret.
   */
  inbound: {
    domain: 'inbound.localhost',
    webhookSecret: 'whsec_bG9jYWwtaW5ib3VuZC1ub3QtYS1zZWNyZXQ=',
  },
} as const;

/** The address of a local object store's S3 API. */
export const localStorageUrl = (port: number = localDev.storage.port): string =>
  `http://${localDev.host}:${port}`;

/** A bucket belongs to one environment, and its name says which. */
export const localBuckets = (environment: string): { originals: string; derivatives: string } => ({
  originals: `originals-${environment}`,
  derivatives: `derivatives-${environment}`,
});

/**
 * Signs session cookies on a developer's machine and in the test suite only.
 * The environment guard refuses it everywhere else.
 */
export const localAuthSecret = 'local-development-only-not-a-secret-0000';

export function localDatabaseUrl(
  role: { name: string; password: string },
  options: { port?: number; database?: string } = {},
): string {
  const port = options.port ?? localDev.port;
  const database = options.database ?? localDev.database;
  return `postgres://${role.name}:${role.password}@${localDev.host}:${port}/${database}`;
}
