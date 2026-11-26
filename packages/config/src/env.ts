/**
 * The environment schema and the side-effect guard (ADR 0007).
 *
 * This is the only module that reads `process.env`. Everything else calls `getEnv()`.
 * The guard refuses to start in any combination that could let a non-production
 * deployment contact a real customer. Error messages name variables, never values.
 */
import { z } from 'zod';
import {
  localAuthSecret,
  localBuckets,
  localDatabaseUrl,
  localDev,
  localStorageUrl,
} from './local-dev.ts';
import { isOnThisMachine, standInProblems } from './env-stand-ins.ts';

export const APP_ENVS = ['development', 'test', 'preview', 'production'] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export type EnvSource = Readonly<Record<string, string | undefined>>;

const url = z.url({ protocol: /^https?$/ });
const withoutTrailingSlash = (value: string): string => value.replace(/\/+$/, '');
/** A bucket name as the S3 API allows it: lower case, digits and hyphens. */
const bucket = z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/);

const schema = z.object({
  APP_ENV: z.enum(APP_ENVS),
  SIDE_EFFECTS: z.enum(['sandbox', 'live']).default('sandbox'),
  /** Connection string for the runtime role `app_user` (no DDL rights). */
  DATABASE_URL: z.string().min(1),
  /** Where staff reach the app, without a trailing slash. Sign-in links and passkeys are bound to it. */
  APP_URL: url.transform(withoutTrailingSlash),
  /** Signs session cookies. At least 32 characters. */
  AUTH_SECRET: z.string().min(32),
  /** Each studio's first address is `<slug>.<SITES_DOMAIN>`. */
  SITES_DOMAIN: z.string().regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/),
  /** The sender of platform emails, e.g. `no-reply@example.com`. */
  EMAIL_FROM: z.email(),
  /** The local mail catcher's HTTP address. Development and test only. */
  MAILPIT_URL: url.optional(),
  /** The port the jobs app listens on when it runs as its own server (this machine, the smoke suite). */
  JOBS_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  /** Where the jobs app listens: this machine only, unless a container must be reached by its neighbours. */
  JOBS_HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
  /**
   * Who runs this platform (ADR 0065): the managed service through its pipeline, or
   * somebody on their own server with Docker Compose, which runs its own Inngest server.
   */
  DEPLOYMENT: z.enum(['managed', 'self-hosted']).default('managed'),
  /** A local Inngest dev server. When set, the job system runs without an account. */
  INNGEST_BASE_URL: url.optional(),
  INNGEST_EVENT_KEY: z.string().min(1).optional(),
  INNGEST_SIGNING_KEY: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  /** The S3 API of the object store: Cloudflare R2 when deployed, the local store on this machine (ADR 0011). */
  STORAGE_ENDPOINT: url.transform(withoutTrailingSlash),
  STORAGE_REGION: z.string().min(1).default('auto'),
  STORAGE_ACCESS_KEY_ID: z.string().min(1),
  STORAGE_SECRET_ACCESS_KEY: z.string().min(1),
  /** Private: what studios uploaded, untouched. Its name ends in the environment, e.g. `studio-originals-preview`. */
  STORAGE_BUCKET_ORIGINALS: bucket,
  /** What the image pipeline made. Read by the public through `MEDIA_URL`. */
  STORAGE_BUCKET_DERIVATIVES: bucket,
  /** Where the public reads the derivatives bucket, without a trailing slash. */
  MEDIA_URL: url.transform(withoutTrailingSlash),
  /** The platform's Stripe key. Read by the jobs app only: nothing else speaks to Stripe (ADR 0051). */
  STRIPE_SECRET_KEY: z.string().min(1).optional(),
  /** Signs the events of the one Connect webhook. The jobs app only. */
  STRIPE_WEBHOOK_SECRET: z.string().min(1).optional(),
  /** A stand-in for Stripe on this machine. Development and test only. */
  STRIPE_API_URL: url.transform(withoutTrailingSlash).optional(),
  /**
   * Where the jobs app speaks to the print lab, WHCC (ADR 0055): the stand-in on this
   * machine, WHCC's stage host outside production, its live host in production only.
   * Each studio brings its own key; the platform holds none. Unset: nobody sells prints.
   */
  WHCC_API_URL: url.transform(withoutTrailingSlash).optional(),
  /**
   * Where the jobs app speaks to Resend about sending domains (ADR 0059): the stand-in on
   * this machine; unset elsewhere means Resend itself.
   */
  RESEND_API_URL: url.transform(withoutTrailingSlash).optional(),
  /** The domain clients reply to: `reply+<token>@` it (ADR 0059). Unset: no replies are filed. */
  INBOUND_DOMAIN: z
    .string()
    .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/)
    .optional(),
  /** Signs what the inbound provider posts to the jobs app (Svix). The jobs app only. */
  INBOUND_WEBHOOK_SECRET: z.string().min(1).optional(),
  /** The jobs app's own public address, where the lab sends its events. */
  JOBS_PUBLIC_URL: url.transform(withoutTrailingSlash).optional(),
  /**
   * Which model answers (ADR 0015): `stand-in` is a fixed set of rules that
   * costs nothing and calls nobody; `anthropic` is Claude and needs a key.
   */
  AI_MODEL: z.enum(['stand-in', 'anthropic']).default('stand-in'),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  /** Where inference may run. Unset, the API decides ("global"). Plan decision 7. */
  AI_INFERENCE_GEO: z.enum(['global', 'us']).optional(),
  /** The most one run of the evals may spend, in millionths of a US dollar (ADR 0061). Unset: two dollars. */
  EVALS_MAX_MICRO_USD: z
    .string()
    .regex(/^\d{1,10}$/)
    .transform(Number)
    .optional(),
  /**
   * A move from the old system (ADR 0062), read by the jobs app only. The old
   * database's copy, restored from a dump: read inside read-only transactions,
   * never written. Outside production it is on this machine. Unset: no studio moves.
   */
  MIGRATION_SOURCE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//)
    .optional(),
  /** The folder of the studio's content pack: its old site's pages as blocks (`migration/<studio>`). */
  MIGRATION_PACK_DIR: z.string().min(1).optional(),
  /** Where the pack's private part is kept: its clients' reviews, outside the repository. */
  MIGRATION_PRIVATE_DIR: z.string().min(1).optional(),
  /**
   * The old system's object store, for copying its files (S3 API). The key is a
   * read-only one, given at the cut-over. Outside production the store is on this machine.
   */
  MIGRATION_FILES_ENDPOINT: url.transform(withoutTrailingSlash).optional(),
  MIGRATION_FILES_BUCKET: z.string().min(1).optional(),
  MIGRATION_FILES_KEY_ID: z.string().min(1).optional(),
  MIGRATION_FILES_SECRET: z.string().min(1).optional(),
  /** Google Places, for a studio's rating while its preview is built. */
  GOOGLE_PLACES_API_KEY: z.string().min(1).optional(),
  /** A stand-in for Google Places on this machine. Development and test only. */
  PLACES_URL: url.transform(withoutTrailingSlash).optional(),
  /** The app's own client at Google, for a studio's calendar (ADR 0048). Both or neither. */
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  /** A stand-in for Google's sign-in and calendar on this machine. Development and test only. */
  GOOGLE_CALENDAR_URL: url.transform(withoutTrailingSlash).optional(),
  /**
   * Addresses on this machine the website reader may fetch although they are
   * not public, as `host:port` separated by commas. Development and test only:
   * this is how a test reads a fixture site. Everywhere else the reader
   * reaches public addresses and nothing else (ADR 0036).
   */
  OUTBOUND_LOCAL_HOSTS: z
    .string()
    .optional()
    .transform((list) =>
      (list ?? '')
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => entry !== ''),
    ),
});

export type Env = Readonly<z.infer<typeof schema>>;

export class EnvError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Refusing to start. Environment problems:\n- ${problems.join('\n- ')}`);
    this.name = 'EnvError';
    this.problems = problems;
  }
}

/** An empty or whitespace-only variable counts as not set. */
function read(source: EnvSource, name: string): string | undefined {
  const value = source[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function isStripeTestKey(key: string): boolean {
  return key.startsWith('sk_test_') || key.startsWith('rk_test_');
}

export function parseEnv(source: EnvSource): Env {
  // Outside a production build, an unset APP_ENV means a developer's machine.
  // A production build (next start, Vercel) must say what it is.
  const appEnv =
    read(source, 'APP_ENV') ??
    (read(source, 'NODE_ENV') === 'production' ? undefined : 'development');
  const development = appEnv === 'development';
  // Only this machine: the fixed local values below are not secrets and reach nobody.
  const local = development || appEnv === 'test';

  // On this machine the files live in the local store, and the public reads its bucket directly.
  const storageEndpoint =
    read(source, 'STORAGE_ENDPOINT') ?? (local ? localStorageUrl() : undefined);
  const buckets = appEnv === 'development' || appEnv === 'test' ? localBuckets(appEnv) : undefined;
  const derivatives = read(source, 'STORAGE_BUCKET_DERIVATIVES') ?? buckets?.derivatives;
  // On a developer's machine Stripe is the stand-in, unless a real test key is set; the
  // stand-in comes with its fixed local key and secret (ADR 0051).
  const stripeApiUrl =
    read(source, 'STRIPE_API_URL') ??
    (development && read(source, 'STRIPE_SECRET_KEY') === undefined
      ? `http://stripe.localhost:${String(localDev.fixturesPort)}`
      : undefined);
  const standInStripe = local && stripeApiUrl !== undefined;

  const parsed = schema.safeParse({
    APP_ENV: appEnv,
    SIDE_EFFECTS: read(source, 'SIDE_EFFECTS'),
    DATABASE_URL:
      read(source, 'DATABASE_URL') ??
      (development ? localDatabaseUrl(localDev.appUser) : undefined),
    APP_URL: read(source, 'APP_URL') ?? (development ? localDev.appUrl : undefined),
    AUTH_SECRET: read(source, 'AUTH_SECRET') ?? (local ? localAuthSecret : undefined),
    SITES_DOMAIN: read(source, 'SITES_DOMAIN') ?? (local ? localDev.sitesDomain : undefined),
    EMAIL_FROM: read(source, 'EMAIL_FROM') ?? (local ? localDev.emailFrom : undefined),
    MAILPIT_URL: read(source, 'MAILPIT_URL') ?? (development ? localDev.mailpitUrl : undefined),
    JOBS_PORT: read(source, 'JOBS_PORT') ?? (development ? localDev.jobsPort : undefined),
    JOBS_HOST: read(source, 'JOBS_HOST'),
    DEPLOYMENT: read(source, 'DEPLOYMENT'),
    INNGEST_BASE_URL:
      read(source, 'INNGEST_BASE_URL') ?? (development ? localDev.inngestUrl : undefined),
    INNGEST_EVENT_KEY: read(source, 'INNGEST_EVENT_KEY'),
    INNGEST_SIGNING_KEY: read(source, 'INNGEST_SIGNING_KEY'),
    RESEND_API_KEY: read(source, 'RESEND_API_KEY'),
    STORAGE_ENDPOINT: storageEndpoint,
    STORAGE_REGION: read(source, 'STORAGE_REGION'),
    STORAGE_ACCESS_KEY_ID:
      read(source, 'STORAGE_ACCESS_KEY_ID') ?? (local ? localDev.storage.accessKeyId : undefined),
    STORAGE_SECRET_ACCESS_KEY:
      read(source, 'STORAGE_SECRET_ACCESS_KEY') ??
      (local ? localDev.storage.secretAccessKey : undefined),
    STORAGE_BUCKET_ORIGINALS: read(source, 'STORAGE_BUCKET_ORIGINALS') ?? buckets?.originals,
    STORAGE_BUCKET_DERIVATIVES: derivatives,
    MEDIA_URL:
      read(source, 'MEDIA_URL') ??
      (local && storageEndpoint !== undefined && derivatives !== undefined
        ? `${withoutTrailingSlash(storageEndpoint)}/${derivatives}`
        : undefined),
    STRIPE_SECRET_KEY:
      read(source, 'STRIPE_SECRET_KEY') ?? (standInStripe ? localDev.stripe.secretKey : undefined),
    STRIPE_WEBHOOK_SECRET:
      read(source, 'STRIPE_WEBHOOK_SECRET') ??
      (standInStripe ? localDev.stripe.webhookSecret : undefined),
    STRIPE_API_URL: stripeApiUrl,
    // On a developer's machine the lab is the stand-in, and its events come to the jobs app here.
    WHCC_API_URL:
      read(source, 'WHCC_API_URL') ??
      (development ? `http://whcc.localhost:${String(localDev.fixturesPort)}/api` : undefined),
    RESEND_API_URL:
      read(source, 'RESEND_API_URL') ??
      (development ? `http://resend.localhost:${String(localDev.fixturesPort)}` : undefined),
    INBOUND_DOMAIN: read(source, 'INBOUND_DOMAIN') ?? (local ? localDev.inbound.domain : undefined),
    INBOUND_WEBHOOK_SECRET:
      read(source, 'INBOUND_WEBHOOK_SECRET') ??
      (local ? localDev.inbound.webhookSecret : undefined),
    JOBS_PUBLIC_URL:
      read(source, 'JOBS_PUBLIC_URL') ??
      (development ? `http://127.0.0.1:${String(localDev.jobsPort)}` : undefined),
    AI_MODEL: read(source, 'AI_MODEL'),
    ANTHROPIC_API_KEY: read(source, 'ANTHROPIC_API_KEY'),
    AI_INFERENCE_GEO: read(source, 'AI_INFERENCE_GEO'),
    EVALS_MAX_MICRO_USD: read(source, 'EVALS_MAX_MICRO_USD'),
    // On a developer's machine the old system is the invented one beside the dev database
    // (`pnpm --filter @studio/jobs migration:old-system` makes it), never a real copy.
    MIGRATION_SOURCE_URL:
      read(source, 'MIGRATION_SOURCE_URL') ??
      (development ? localDatabaseUrl(localDev.superuser, { database: 'old_system' }) : undefined),
    MIGRATION_PACK_DIR: read(source, 'MIGRATION_PACK_DIR'),
    MIGRATION_PRIVATE_DIR: read(source, 'MIGRATION_PRIVATE_DIR'),
    MIGRATION_FILES_ENDPOINT: read(source, 'MIGRATION_FILES_ENDPOINT'),
    MIGRATION_FILES_BUCKET: read(source, 'MIGRATION_FILES_BUCKET'),
    MIGRATION_FILES_KEY_ID: read(source, 'MIGRATION_FILES_KEY_ID'),
    MIGRATION_FILES_SECRET: read(source, 'MIGRATION_FILES_SECRET'),
    GOOGLE_PLACES_API_KEY: read(source, 'GOOGLE_PLACES_API_KEY'),
    PLACES_URL: read(source, 'PLACES_URL'),
    GOOGLE_CLIENT_ID: read(source, 'GOOGLE_CLIENT_ID'),
    GOOGLE_CLIENT_SECRET: read(source, 'GOOGLE_CLIENT_SECRET'),
    // On a developer's machine the calendar is the stand-in, unless a real client is set.
    GOOGLE_CALENDAR_URL:
      read(source, 'GOOGLE_CALENDAR_URL') ??
      (development && read(source, 'GOOGLE_CLIENT_ID') === undefined
        ? `http://google.localhost:${String(localDev.fixturesPort)}`
        : undefined),
    OUTBOUND_LOCAL_HOSTS: read(source, 'OUTBOUND_LOCAL_HOSTS'),
  });

  if (!parsed.success) {
    throw new EnvError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }

  const env = parsed.data;
  const production = env.APP_ENV === 'production';
  const problems: string[] = [];

  if (env.SIDE_EFFECTS === 'live' && !production) {
    problems.push('SIDE_EFFECTS=live is only allowed when APP_ENV=production');
  }
  if (!production && env.RESEND_API_KEY !== undefined) {
    problems.push('RESEND_API_KEY must not be set outside production: email goes to the sandbox');
  }
  if (production && env.SIDE_EFFECTS === 'live' && env.RESEND_API_KEY === undefined) {
    problems.push('RESEND_API_KEY is required when SIDE_EFFECTS=live: nothing else can send email');
  }
  if (
    !production &&
    env.STRIPE_SECRET_KEY !== undefined &&
    !isStripeTestKey(env.STRIPE_SECRET_KEY)
  ) {
    problems.push('STRIPE_SECRET_KEY must be a test key (sk_test_ or rk_test_) outside production');
  }
  if (read(source, 'DATABASE_MIGRATOR_URL') !== undefined) {
    problems.push(
      'DATABASE_MIGRATOR_URL must not be set for the application: only the deploy pipeline migrates',
    );
  }
  if (!local && env.AUTH_SECRET === localAuthSecret) {
    problems.push('AUTH_SECRET must not be the local development value outside development');
  }
  if (!local && env.MAILPIT_URL !== undefined) {
    problems.push(
      'MAILPIT_URL is only for development and test: elsewhere email goes to the sandbox table or the provider',
    );
  }
  if (production && env.DEPLOYMENT === 'managed' && env.INNGEST_BASE_URL !== undefined) {
    problems.push('INNGEST_BASE_URL must not be set in production: jobs run on Inngest Cloud');
  }
  // A self-hosted platform runs its own Inngest server, signed like the cloud (ADR 0065).
  if (
    production &&
    env.DEPLOYMENT === 'self-hosted' &&
    (env.INNGEST_BASE_URL === undefined ||
      env.INNGEST_EVENT_KEY === undefined ||
      env.INNGEST_SIGNING_KEY === undefined)
  ) {
    problems.push(
      'A self-hosted production platform names its Inngest server: INNGEST_BASE_URL, INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY',
    );
  }
  if (production && !env.APP_URL.startsWith('https://')) {
    problems.push('APP_URL must use https in production');
  }
  if (local && !isOnThisMachine(env.STORAGE_ENDPOINT)) {
    problems.push(
      'STORAGE_ENDPOINT must be on this machine in development and test: uploaded files never leave it',
    );
  }
  if (!local && env.STORAGE_SECRET_ACCESS_KEY === localDev.storage.secretAccessKey) {
    problems.push(
      'STORAGE_SECRET_ACCESS_KEY must not be the local development value outside development and test',
    );
  }
  for (const name of ['STORAGE_ENDPOINT', 'MEDIA_URL'] as const) {
    if (production && !env[name].startsWith('https://')) {
      problems.push(`${name} must use https in production`);
    }
  }
  // A bucket's name ends in its environment, so a preview cannot be pointed at production's files.
  for (const name of ['STORAGE_BUCKET_ORIGINALS', 'STORAGE_BUCKET_DERIVATIVES'] as const) {
    if (!env[name].endsWith(`-${env.APP_ENV}`)) {
      problems.push(`${name} must end in "-${env.APP_ENV}": a bucket belongs to one environment`);
    }
  }
  if (env.STORAGE_BUCKET_ORIGINALS === env.STORAGE_BUCKET_DERIVATIVES) {
    problems.push(
      'STORAGE_BUCKET_ORIGINALS and STORAGE_BUCKET_DERIVATIVES must be two buckets: one is private, the other is read by the public',
    );
  }

  // Models and Google (ADR 0015). The suite never calls a paid API, and production never answers from fixed rules.
  const test = env.APP_ENV === 'test';
  if (test && env.AI_MODEL !== 'stand-in') {
    problems.push('AI_MODEL must be "stand-in" in test: the suite never calls a paid API');
  }
  for (const name of [
    'ANTHROPIC_API_KEY',
    'GOOGLE_PLACES_API_KEY',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
  ] as const) {
    if (test && env[name] !== undefined) {
      problems.push(`${name} must not be set in test: the suite never calls a paid API`);
    }
  }
  if (env.AI_MODEL === 'anthropic' && env.ANTHROPIC_API_KEY === undefined) {
    problems.push('ANTHROPIC_API_KEY is required when AI_MODEL=anthropic');
  }
  if (production && env.AI_MODEL !== 'anthropic') {
    problems.push(
      'AI_MODEL must be "anthropic" in production: a studio never gets an answer from the stand-in',
    );
  }
  if ((env.GOOGLE_CLIENT_ID === undefined) !== (env.GOOGLE_CLIENT_SECRET === undefined)) {
    problems.push('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set together or not at all');
  }
  // The old system's data are a studio's clients: outside production they are only ever read here.
  if (!production) {
    for (const name of ['MIGRATION_SOURCE_URL', 'MIGRATION_FILES_ENDPOINT'] as const) {
      const value = env[name];
      // A `postgres://` address is a URL too: its host is read the same way.
      if (value !== undefined && (!URL.canParse(value) || !isOnThisMachine(value))) {
        problems.push(
          `${name} must be on this machine outside production: the old system's data are a studio's clients`,
        );
      }
    }
  }
  const files = [
    env.MIGRATION_FILES_ENDPOINT,
    env.MIGRATION_FILES_BUCKET,
    env.MIGRATION_FILES_KEY_ID,
    env.MIGRATION_FILES_SECRET,
  ];
  if (files.some((value) => value !== undefined) && files.some((value) => value === undefined)) {
    problems.push(
      'MIGRATION_FILES_ENDPOINT, _BUCKET, _KEY_ID and _SECRET are set together or not at all',
    );
  }
  problems.push(...standInProblems(env));

  if (problems.length > 0) throw new EnvError(problems);
  return Object.freeze(env);
}

export const EMAIL_DESTINATIONS = ['mailpit', 'sandbox', 'provider'] as const;
export type EmailDestination = (typeof EMAIL_DESTINATIONS)[number];

/**
 * Where an email goes, decided by the environment and by nothing else
 * (non-negotiable 5). Outside live production nothing can reach a real inbox:
 *   development, test      → Mailpit, the mail catcher on this machine
 *   preview                → the sandbox table, shown in the app
 *   production, sandboxed  → the same table
 *   production, live       → the email provider
 */
export function emailDestination(env: Pick<Env, 'APP_ENV' | 'SIDE_EFFECTS'>): EmailDestination {
  if (env.SIDE_EFFECTS === 'live') {
    // `parseEnv` already refuses this combination. Checked again, because this is the door to real inboxes.
    if (env.APP_ENV !== 'production') throw new Error('Live email is only possible in production.');
    return 'provider';
  }
  return env.APP_ENV === 'development' || env.APP_ENV === 'test' ? 'mailpit' : 'sandbox';
}

let cached: Env | undefined;

/** The validated environment of this process. Throws `EnvError` if it is unsafe or incomplete. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

const migratorSchema = z.object({
  APP_ENV: z.enum(APP_ENVS),
  DATABASE_MIGRATOR_URL: z.string().min(1),
});

export type MigratorEnv = Readonly<z.infer<typeof migratorSchema>>;

/** For the migration command only: it runs in the deploy pipeline as the `migrator` role. */
export function parseMigratorEnv(source: EnvSource): MigratorEnv {
  const parsed = migratorSchema.safeParse({
    APP_ENV: read(source, 'APP_ENV'),
    DATABASE_MIGRATOR_URL: read(source, 'DATABASE_MIGRATOR_URL'),
  });
  if (!parsed.success) {
    throw new EnvError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  return Object.freeze(parsed.data);
}

export function getMigratorEnv(): MigratorEnv {
  return parseMigratorEnv(process.env);
}

const storeSchema = z.object({
  APP_ENV: z.enum(APP_ENVS),
  STORE_PORT: z.coerce.number().int().min(1).max(65535).default(25439),
  STORE_DATA_DIR: z.string().min(1),
  /** The admin's origins, space or comma between them: only their pages may upload from a browser. */
  STORE_ALLOWED_ORIGINS: z.string().min(1),
  STORAGE_ACCESS_KEY_ID: z.string().min(8),
  STORAGE_SECRET_ACCESS_KEY: z.string().min(16),
});

export type StoreEnv = Readonly<z.infer<typeof storeSchema>>;

/**
 * For the platform's own object store run as a service of the self-hosted stack
 * (ADR 0065). Outside development and test, its key is never the local one.
 */
export function getStoreEnv(source: EnvSource = process.env): StoreEnv {
  const parsed = storeSchema.safeParse(
    Object.fromEntries(Object.keys(storeSchema.shape).map((name) => [name, read(source, name)])),
  );
  if (!parsed.success) {
    throw new EnvError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  const local = parsed.data.APP_ENV === 'development' || parsed.data.APP_ENV === 'test';
  if (!local && parsed.data.STORAGE_SECRET_ACCESS_KEY === localDev.storage.secretAccessKey) {
    throw new EnvError(['STORAGE_SECRET_ACCESS_KEY must not be the local development value here']);
  }
  return Object.freeze(parsed.data);
}

export {
  isOnThisMachine,
  localAuthSecret,
  localBuckets,
  localDatabaseUrl,
  localDev,
  localStorageUrl,
};
