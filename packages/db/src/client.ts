import type { AppEnv } from '@studio/config/env';
import { asc, eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { z } from 'zod';
import { createIdentityAdapter, type IdentityAdapter } from './identity-adapter.ts';
import * as schema from './schema/index.ts';

type Root = NodePgDatabase<typeof schema>;
type Tx = Parameters<Parameters<Root['transaction']>[0]>[0];

declare const scope: unique symbol;

/** A transaction that belongs to one studio. Row-level security limits it to that studio's rows. */
export type StudioTx = Tx & { readonly [scope]: 'studio' };

/**
 * A transaction with no studio. It sees identity tables and platform rows
 * (the ones without a studio), and no studio's data at all.
 */
export type PlatformTx = Tx & { readonly [scope]: 'platform' };

/** For queries on shared tables, which hold both studio rows and platform rows. */
export type AnyTx = StudioTx | PlatformTx;

/** The application pointed at a database that belongs to another environment. */
export class DatabaseEnvironmentMismatch extends Error {
  constructor(expected: AppEnv, actual: string | undefined) {
    super(
      `This application runs as "${expected}" but its database is marked ` +
        `"${actual ?? 'unmarked'}". Refusing to use it.`,
    );
    this.name = 'DatabaseEnvironmentMismatch';
  }
}

export class InvalidStudioId extends Error {
  constructor() {
    super('The studio id is not a UUID.');
    this.name = 'InvalidStudioId';
  }
}

export class InvalidUserId extends Error {
  constructor() {
    super('The user id is not a UUID.');
    this.name = 'InvalidUserId';
  }
}

export interface DatabaseHealth {
  environment: AppEnv;
  migrationsApplied: number;
}

/** One studio a person works for. */
export interface Membership {
  studioId: string;
  slug: string;
  name: string;
  role: schema.MemberRole;
}

/** The studio whose public site answers on a host, and the host that site is served on. */
export interface SiteHost {
  studioId: string;
  primaryHost: string;
}

/**
 * The application's only door to Postgres.
 *
 * Tenant data is reached through `withStudio` and nothing else. The other
 * methods are the few platform-level questions, each one explicit.
 */
export interface Database {
  /** Runs `work` in one transaction scoped to `studioId` (ADR 0005). */
  withStudio<T>(studioId: string, work: (tx: StudioTx) => Promise<T>): Promise<T>;
  /**
   * Runs `work` in one transaction with no studio: identity and platform rows only.
   * Lint allows this in the auth, email and kernel code, never in a feature.
   */
  withPlatform<T>(work: (tx: PlatformTx) => Promise<T>): Promise<T>;
  /** The studios a signed-in person works for. The one question asked across studios per person. */
  membershipsOf(userId: string): Promise<Membership[]>;
  /**
   * Which scopes have outbox events older than `minAgeSeconds` that were never handed over.
   * A studio id, or `null` for platform events. The one question the sweeper asks across studios.
   */
  pendingOutboxScopes(minAgeSeconds: number): Promise<(string | null)[]>;
  /**
   * Which studios have files whose time is up: removed before one moment, an
   * upload begun before another that never arrived, or marked for erasing before
   * a third and still there. Studio ids and nothing else.
   */
  assetsDueScopes(due: {
    removedBefore: Date;
    begunBefore: Date;
    markedBefore: Date;
  }): Promise<string[]>;
  /** Which studios have a scheduled publication due at `dueBefore`. Ids only (ADR 0042). */
  pageSchedulesDueScopes(dueBefore: Date): Promise<string[]>;
  /** The studios whose Google calendar is connected and can be read (ADR 0048): ids, nothing else. */
  calendarConnectedScopes(): Promise<string[]>;
  /** The studios that switched payment reminders on (ADR 0050): ids, nothing else. */
  invoiceReminderScopes(): Promise<string[]>;
  /**
   * The studios with a sent gallery that closes after `now` and by `closesBefore`
   * and was not reminded, or a gallery ZIP made by `madeBefore` and not erased
   * (ADR 0054): ids, nothing else.
   */
  galleryDueScopes(due: { now: Date; closesBefore: Date; madeBefore: Date }): Promise<string[]>;
  /**
   * The studios with a sent contract nobody signed by `now`, or a questionnaire not answered or
   * reminded that closes after `now` and by `remindsBefore` (ADR 0058): ids, nothing else.
   */
  paperworkDueScopes(due: { now: Date; remindsBefore: Date }): Promise<string[]>;
  /** The studio whose lab account has this webhook name (ADR 0055), for an event that names only it. */
  studioForLabWebhook(ref: string): Promise<string | undefined>;
  /**
   * The studio an inbound email was written to (ADR 0059): the one whose reply
   * token has this hash, or else the one with this slug. An id, or nothing.
   */
  studioForInbound(lookup: {
    tokenHash: string | null;
    slug: string | null;
  }): Promise<string | undefined>;
  /** The studios with a sequence send due by `now` and not settled (ADR 0059): ids only. */
  sequenceSendsDueScopes(now: Date): Promise<string[]>;
  /** The studios with print orders still on their way to the client, for the lab sweep: ids only. */
  printOpenScopes(): Promise<string[]>;
  /** The studio whose Stripe account this is (ADR 0051), for an event that names only the account. */
  studioForStripeAccount(accountId: string): Promise<string | undefined>;
  /** The studios that have a Stripe account, for the reconciliation sweep: ids, nothing else. */
  stripeConnectedScopes(): Promise<string[]>;
  /**
   * Which studio's public site answers on `host`. The one question asked before a
   * studio is known: it takes one exact host and can never list hosts.
   */
  siteForHost(host: string): Promise<SiteHost | undefined>;
  /**
   * Where one address on `host` leads now, if it leads elsewhere on that site.
   * Asked before a studio is known, like the question above: it takes one exact
   * host and one exact address, in the one spelling redirects are kept in, and
   * can never list anything.
   */
  redirectFor(host: string, path: string): Promise<string | undefined>;
  /** Storage for the auth library (ADR 0006). Nothing else may use it. */
  readonly identityAdapter: IdentityAdapter;
  /** Platform-level facts for the health check. Contains no tenant data. */
  health(): Promise<DatabaseHealth>;
  close(): Promise<void>;
}

export interface ConnectOptions {
  /** Connection string of the runtime role `app_user`. */
  url: string;
  /** The environment this process runs as. Must equal the database's own marker. */
  environment: AppEnv;
  maxConnections?: number;
}

const uuidSchema = z.uuid();

export function connectDatabase(options: ConnectOptions): Database {
  const pool = new pg.Pool({
    connectionString: options.url,
    max: options.maxConnections ?? 10,
  });
  const root = drizzle({ client: pool, schema });

  let verified = false;
  let mismatch: DatabaseEnvironmentMismatch | undefined;

  // A mismatch is permanent for this process; a connection error is retried next time.
  const verifyEnvironment = async (): Promise<void> => {
    if (verified) return;
    if (mismatch) throw mismatch;
    const rows = await root
      .select({ value: schema.platformMeta.value })
      .from(schema.platformMeta)
      .where(eq(schema.platformMeta.key, 'app_env'));
    const actual = rows[0]?.value;
    if (actual !== options.environment) {
      mismatch = new DatabaseEnvironmentMismatch(options.environment, actual);
      throw mismatch;
    }
    verified = true;
  };

  return {
    async withStudio(studioId, work) {
      const parsed = uuidSchema.safeParse(studioId);
      if (!parsed.success) throw new InvalidStudioId();
      await verifyEnvironment();
      return root.transaction(async (tx) => {
        // Transaction-local, so it is safe behind a transaction-mode connection pooler
        // and can never leak into the next request on the same connection.
        await tx.execute(sql`select set_config('app.studio_id', ${parsed.data}, true)`);
        return work(tx as StudioTx);
      });
    },

    async withPlatform(work) {
      await verifyEnvironment();
      // No studio is set, so row-level security hides every studio's rows.
      return root.transaction((tx) => work(tx as PlatformTx));
    },

    async membershipsOf(userId) {
      const parsed = uuidSchema.safeParse(userId);
      if (!parsed.success) throw new InvalidUserId();
      await verifyEnvironment();
      return root.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.user_id', ${parsed.data}, true)`);
        return tx
          .select({
            studioId: schema.studios.id,
            slug: schema.studios.slug,
            name: schema.studios.name,
            role: schema.members.role,
          })
          .from(schema.members)
          .innerJoin(schema.studios, eq(schema.studios.id, schema.members.studioId))
          .where(eq(schema.members.userId, parsed.data))
          .orderBy(asc(schema.studios.name));
      });
    },

    async pendingOutboxScopes(minAgeSeconds) {
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string | null }>(
        sql`select studio_id from outbox_pending_scopes(${Math.max(0, Math.trunc(minAgeSeconds))})`,
      );
      return result.rows.map((row) => row.studio_id);
    },

    async invoiceReminderScopes() {
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string }>(
        sql`select studio_id from invoice_reminder_scopes()`,
      );
      return result.rows.map((row) => row.studio_id);
    },
    async paperworkDueScopes({ now, remindsBefore }) {
      await verifyEnvironment();
      const at = (moment: Date) => sql`${moment.toISOString()}::timestamptz`;
      const result = await root.execute<{ studio_id: string }>(
        sql`select studio_id from paperwork_due_scopes(${at(now)}, ${at(remindsBefore)})`,
      );
      return result.rows.map((row) => row.studio_id);
    },
    async galleryDueScopes({ now, closesBefore, madeBefore }) {
      await verifyEnvironment();
      const at = (moment: Date) => sql`${moment.toISOString()}::timestamptz`;
      const result = await root.execute<{ studio_id: string }>(
        sql`select studio_id from gallery_due_scopes(${at(now)}, ${at(closesBefore)}, ${at(madeBefore)})`,
      );
      return result.rows.map((row) => row.studio_id);
    },
    async studioForInbound({ tokenHash, slug }) {
      const hash = tokenHash !== null && /^[A-Za-z0-9_-]{43}$/.test(tokenHash) ? tokenHash : null;
      const name =
        slug !== null && /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(slug) ? slug : null;
      if (hash === null && name === null) return undefined;
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string | null }>(
        sql`select studio_for_inbound(${hash}, ${name}) as studio_id`,
      );
      return result.rows[0]?.studio_id ?? undefined;
    },
    async sequenceSendsDueScopes(now) {
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string }>(
        sql`select studio_id from sequence_sends_due_scopes(${now.toISOString()}::timestamptz)`,
      );
      return result.rows.map((row) => row.studio_id);
    },
    async studioForLabWebhook(ref) {
      if (!/^[a-f0-9]{32}$/.test(ref)) return undefined;
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string | null }>(
        sql`select studio_for_lab_webhook(${ref}) as studio_id`,
      );
      return result.rows[0]?.studio_id ?? undefined;
    },
    async printOpenScopes() {
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string }>(
        sql`select studio_id from print_open_scopes()`,
      );
      return result.rows.map((row) => row.studio_id);
    },
    async studioForStripeAccount(accountId) {
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string | null }>(
        sql`select studio_for_stripe_account(${accountId}) as studio_id`,
      );
      return result.rows[0]?.studio_id ?? undefined;
    },
    async stripeConnectedScopes() {
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string }>(
        sql`select studio_id from stripe_connected_scopes()`,
      );
      return result.rows.map((row) => row.studio_id);
    },
    async calendarConnectedScopes() {
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string }>(
        sql`select studio_id from calendar_connected_scopes()`,
      );
      return result.rows.map((row) => row.studio_id);
    },
    async pageSchedulesDueScopes(dueBefore) {
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string }>(
        sql`select studio_id from page_schedules_due_scopes(${dueBefore.toISOString()}::timestamptz)`,
      );
      return result.rows.map((row) => row.studio_id);
    },
    async assetsDueScopes({ removedBefore, begunBefore, markedBefore }) {
      await verifyEnvironment();
      const at = (moment: Date) => sql`${moment.toISOString()}::timestamptz`;
      const result = await root.execute<{ studio_id: string }>(
        sql`select studio_id from assets_due_scopes(${at(removedBefore)}, ${at(begunBefore)}, ${at(markedBefore)})`,
      );
      return result.rows.map((row) => row.studio_id);
    },

    async siteForHost(host) {
      const lookup = host.trim().toLowerCase();
      // A DNS name is at most 253 characters; anything else cannot be a host of ours.
      if (lookup === '' || lookup.length > 253) return undefined;
      await verifyEnvironment();
      const result = await root.execute<{ studio_id: string; primary_host: string }>(
        sql`select studio_id, primary_host from site_for_host(${lookup})`,
      );
      const row = result.rows[0];
      return row === undefined
        ? undefined
        : { studioId: row.studio_id, primaryHost: row.primary_host };
    },

    async redirectFor(host, path) {
      const lookup = host.trim().toLowerCase();
      // Nothing of ours is longer than this. What is cannot be an address somebody kept.
      if (lookup === '' || lookup.length > 253 || path.length > 400) return undefined;
      await verifyEnvironment();
      const result = await root.execute<{ to_path: string }>(
        sql`select to_path from site_redirect_for(${lookup}, ${path})`,
      );
      return result.rows[0]?.to_path;
    },

    identityAdapter: createIdentityAdapter(root),

    async health() {
      await verifyEnvironment();
      // Raw SQL because the migrations table belongs to the migration tool, not to our schema.
      const result = await root.execute<{ applied: number }>(
        sql`select count(*)::int as applied from drizzle.__drizzle_migrations`,
      );
      return {
        environment: options.environment,
        migrationsApplied: result.rows[0]?.applied ?? 0,
      };
    },

    async close() {
      await pool.end();
    },
  };
}
