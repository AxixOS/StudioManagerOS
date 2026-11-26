/**
 * The one configuration of the auth library (ADR 0006, as amended by ADR 0025).
 * It handles identity only: who a person is, their sessions, sign-in links and
 * passkeys. Which studio a person works for, and as what, is ours: the
 * `members` table, written by commands.
 *
 * The web app and the jobs app each build an instance from this function.
 * Only the jobs app passes `sendMagicLink`, so only the jobs app can send.
 */
import { passkey } from '@better-auth/passkey';
import type { Env } from '@studio/config/env';
import { product } from '@studio/config/product';
import { queries, type Database } from '@studio/db';
import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { magicLink } from 'better-auth/plugins/magic-link';
import { mcpPlugins } from './mcp.ts';

/** How long a sign-in link works. Each link works once. */
export const MAGIC_LINK_MINUTES = 15;

const DAY = 24 * 60 * 60;

export interface MagicLinkDelivery {
  email: string;
  /** The single-use sign-in address. It exists only here and in the email itself. */
  url: string;
  locale: string;
  /** The request this link answers. Used as the idempotency key of the email. */
  requestId: string;
}

export interface AuthOptions {
  db: Database;
  env: Pick<Env, 'APP_ENV' | 'APP_URL' | 'AUTH_SECRET'>;
  /** Passed by the jobs app only. Without it, minting a link fails instead of sending. */
  sendMagicLink?: (delivery: MagicLinkDelivery) => Promise<void>;
  /** Framework glue from the web app, such as writing cookies in server actions. */
  plugins?: BetterAuthPlugin[];
}

export function createAuth(options: AuthOptions) {
  const { db, env } = options;
  const appUrl = new URL(env.APP_URL);
  const deployed = env.APP_ENV === 'preview' || env.APP_ENV === 'production';

  return betterAuth({
    appName: product.name,
    baseURL: env.APP_URL,
    basePath: '/api/auth',
    secret: env.AUTH_SECRET,
    database: db.identityAdapter,
    telemetry: { enabled: false },

    // No passwords anywhere: people sign in with an emailed link or a passkey.
    emailAndPassword: { enabled: false },

    advanced: {
      // Ids come from Postgres (`uuidv7()`), like every other id in the system.
      database: { generateId: false },
      cookiePrefix: 'studio',
      useSecureCookies: appUrl.protocol === 'https:',
      // The library relaxes both checks by default when it detects a test runner.
      // Pinned on, so the tests exercise exactly what production runs.
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    // Tokens are stored hashed: a read of the table gives nothing that signs anyone in.
    verification: { storeIdentifier: 'hashed' },
    // Counted in Postgres so every server instance shares the limits. Off on this
    // machine, where every request comes from the same address.
    rateLimit: { enabled: deployed, storage: 'database' },

    // A link is requested through our own action, which only records the request.
    // The jobs app mints the link, so this endpoint is closed to the outside.
    // The JWT plugin's own token endpoint is closed too: tokens come from the OAuth provider (ADR 0057).
    disabledPaths: ['/sign-in/magic-link', '/token'],

    databaseHooks: {
      session: {
        create: {
          async after(session, context) {
            // Sign-ins are audited (ADR 0006). The entry must never block a sign-in.
            await db
              .withPlatform((tx) =>
                queries.audit.insertAuditEntry(tx, {
                  studioId: null,
                  actorType: 'user',
                  actorId: session.userId,
                  door: 'ui',
                  action: 'auth.sign-in',
                  entityType: 'session',
                  outcome: 'ok',
                  detail: { via: context?.path ?? 'unknown' },
                }),
              )
              .catch(() => undefined);
          },
        },
      },
    },

    plugins: [
      magicLink({
        expiresIn: MAGIC_LINK_MINUTES * 60,
        storeToken: 'hashed',
        async sendMagicLink({ email, url, metadata }) {
          if (options.sendMagicLink === undefined) {
            throw new Error('Sign-in links are sent by the jobs app, never by this process.');
          }
          const { locale, requestId } = (metadata ?? {}) as Record<string, unknown>;
          await options.sendMagicLink({
            email,
            url,
            locale: typeof locale === 'string' ? locale : 'en',
            requestId: typeof requestId === 'string' ? requestId : email,
          });
        },
      }),
      passkey({
        // Staff sign in on the app domain only, so one passkey works for every studio they belong to.
        rpID: appUrl.hostname,
        rpName: product.name,
        origin: appUrl.origin,
      }),
      // The OAuth provider of the studio MCP server (ADR 0057).
      ...mcpPlugins(db, env),
      ...(options.plugins ?? []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
