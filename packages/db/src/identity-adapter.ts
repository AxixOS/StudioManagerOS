/**
 * Storage for the auth library (ADR 0006): its accounts, sessions, sign-in
 * tokens and passkeys live in our Postgres, in the tables of `schema/identity.ts`.
 *
 * It is built here so that this package stays the only one that touches the
 * database driver. The adapter runs with no studio set, which is the only
 * context in which row-level security shows these tables.
 */
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from './schema/index.ts';
import {
  accounts,
  passkeys,
  rateLimits,
  sessions,
  users,
  verifications,
} from './schema/identity.ts';
import {
  jwks,
  oauthAccessTokens,
  oauthClientAssertions,
  oauthClientResources,
  oauthClients,
  oauthConsents,
  oauthRefreshTokens,
  oauthResources,
} from './schema/oauth.ts';

export type IdentityAdapter = ReturnType<typeof drizzleAdapter>;

export function createIdentityAdapter(root: NodePgDatabase<typeof schema>): IdentityAdapter {
  return drizzleAdapter(root, {
    provider: 'pg',
    // The library says `user`; our tables are plural.
    usePlural: true,
    schema: {
      users,
      sessions,
      accounts,
      verifications,
      passkeys,
      rateLimits,
      // The OAuth provider of the studio MCP server (ADR 0057). The library's `jwks`, made plural.
      oauthClients,
      oauthResources,
      oauthClientResources,
      oauthRefreshTokens,
      oauthAccessTokens,
      oauthConsents,
      oauthClientAssertions,
      jwkss: jwks,
    },
  });
}
