/**
 * The OAuth 2.1 provider of the studio MCP server (ADR 0057): Better Auth's
 * `mcp()` with the JWT plugin. A person signs in, picks the studio the client
 * may act in when they belong to more than one, and consents. The access token
 * is bound to the server's address and names the studio; whether the person
 * still works there is checked again on every call, by the server.
 */
import { mcp } from '@better-auth/mcp';
import type { Env } from '@studio/config/env';
import { queries, type Database } from '@studio/db';
import { APIError } from 'better-auth/api';
import { jwt } from 'better-auth/plugins/jwt';

/** The claim of an access token that names its studio. */
export const STUDIO_CLAIM = 'studio';

/** How long an access token works: short, because it cannot be taken back. */
export const MCP_ACCESS_TOKEN_SECONDS = 15 * 60;

/** Where the studio MCP server is, as tokens name it: the resource they are bound to. */
export const mcpResource = (appUrl: string): string => `${appUrl.replace(/\/$/, '')}/mcp`;

/** The pages of the sign-in that are ours. */
export const MCP_PAGES = { consent: '/connect/consent', studio: '/connect/studio' } as const;

/** The studio this sign-in session may act in: the only one, or the one the person chose. */
export async function studioOfSession(
  db: Database,
  userId: string,
  sessionId: string,
): Promise<string | undefined> {
  const memberships = await db.membershipsOf(userId);
  if (memberships.length === 1) return memberships[0]?.studioId;
  const choice = await db.withPlatform((tx) => queries.oauth.findStudioChoice(tx, sessionId));
  const chosen = choice?.userId === userId ? choice.chosenStudioId : undefined;
  return memberships.some((membership) => membership.studioId === chosen) ? chosen : undefined;
}

/**
 * Keeps the studio a person picked for an MCP client, for this sign-in session.
 * Only a studio the person works for can be picked: `false` for any other.
 */
export async function chooseStudio(
  db: Database,
  choice: { sessionId: string; userId: string; studioId: string; now: Date },
): Promise<boolean> {
  const memberships = await db.membershipsOf(choice.userId);
  if (!memberships.some((membership) => membership.studioId === choice.studioId)) return false;
  await db.withPlatform((tx) =>
    queries.oauth.saveStudioChoice(tx, {
      sessionId: choice.sessionId,
      userId: choice.userId,
      chosenStudioId: choice.studioId,
      now: choice.now,
    }),
  );
  return true;
}

/**
 * The address that carries an authorization on after an emailed sign-in link:
 * the authorize request again, rebuilt from the parameters the signed query
 * names (`ba_param`). `undefined` when the query is not an authorization's.
 */
export function authorizeAgain(
  query: Record<string, string | string[] | undefined>,
): string | undefined {
  const named = query.ba_param;
  const names = Array.isArray(named) ? named : named === undefined ? [] : [named];
  if (names.length === 0) return undefined;
  const again = new URLSearchParams();
  for (const name of names) {
    const value = query[name];
    for (const each of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      again.append(name, each);
    }
  }
  return `/api/auth/oauth2/authorize?${again.toString()}`;
}

export function mcpPlugins(db: Database, env: Pick<Env, 'APP_URL'>) {
  return [
    // Access tokens are JWTs bound to the server's address; the plugin's own token endpoint is closed.
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource: mcpResource(env.APP_URL),
      loginPage: '/sign-in',
      consentPage: MCP_PAGES.consent,
      accessTokenExpiresIn: MCP_ACCESS_TOKEN_SECONDS,
      // Claude and ChatGPT register themselves; registering grants nothing until a person consents.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      postLogin: {
        page: MCP_PAGES.studio,
        // A person in several studios picks one; a person in one has nothing to pick.
        async shouldRedirect({ user, session }) {
          if ((await studioOfSession(db, user.id, session.id)) !== undefined) return false;
          const memberships = await db.membershipsOf(user.id);
          const only = memberships.length === 1 ? memberships[0] : undefined;
          if (only === undefined) return true;
          await chooseStudio(db, {
            sessionId: session.id,
            userId: user.id,
            studioId: only.studioId,
            now: new Date(),
          });
          return false;
        },
        async consentReferenceId({ user, session }) {
          const studioId = await studioOfSession(db, user.id, session.id);
          if (studioId === undefined) {
            throw new APIError('FORBIDDEN', { message: 'No studio was chosen.' });
          }
          return studioId;
        },
      },
      // The token names its studio, and is issued only while the person works there.
      async customAccessTokenClaims({ user, referenceId }) {
        if (user === undefined || user === null || referenceId === undefined) {
          throw new APIError('FORBIDDEN', { message: 'A token acts in one studio.' });
        }
        const memberships = await db.membershipsOf(user.id);
        if (!memberships.some((membership) => membership.studioId === referenceId)) {
          throw new APIError('FORBIDDEN', { message: 'Not a member of that studio.' });
        }
        return { [STUDIO_CLAIM]: referenceId };
      },
    }),
  ];
}
