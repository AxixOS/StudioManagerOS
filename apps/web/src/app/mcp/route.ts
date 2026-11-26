/**
 * The studio MCP server (ADR 0057), at `/mcp` on the app's own host. A client
 * signs a person in with OAuth; the access token is checked (signature, issuer,
 * audience, expiry) by the auth library, and then whether the person still
 * works for the studio the token names, now. Every tool is a command, run as
 * the `mcp-studio` actor with the person's own rights.
 */
import { requireMcpAuth } from '@better-auth/mcp';
import { mcpResource, STUDIO_CLAIM } from '@studio/auth';
import type { McpStudioActor } from '@studio/core/kernel';
import { getEnv } from '@studio/config/env';
import { createMcpHandler, originValidationResponse } from '@modelcontextprotocol/server';
import { getAuth } from '@/server/auth.ts';
import { getDatabase } from '@/server/database.ts';
import { studioServer } from '@/server/mcp/studio-server.ts';

export const dynamic = 'force-dynamic';

const refused = (status: number, message: string): Response =>
  Response.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message } }, { status });

async function answer(request: Request): Promise<Response> {
  const env = getEnv();
  const guarded = requireMcpAuth(
    // The MCP plugin was typed against its own copy of the auth library's types, which spell one
    // option (`verification`) differently; at run time it is the same library and instance.
    getAuth() as unknown as Parameters<typeof requireMcpAuth>[0],
    async (verified, claims) => {
      const userId = typeof claims.sub === 'string' ? claims.sub : undefined;
      const studioId = claims[STUDIO_CLAIM];
      const clientId = typeof claims.azp === 'string' ? claims.azp : undefined;
      if (userId === undefined || typeof studioId !== 'string' || clientId === undefined) {
        return refused(403, 'This token names no studio.');
      }
      // Who the person is to the studio now, not when the token was issued.
      const membership = (await getDatabase().membershipsOf(userId)).find(
        (each) => each.studioId === studioId,
      );
      if (membership === undefined) return refused(403, 'No longer a member of this studio.');
      const actor: McpStudioActor & { role: NonNullable<McpStudioActor['role']> } = {
        kind: 'mcp-studio',
        door: 'mcp-studio',
        userId,
        role: membership.role,
        studioId,
        tokenId: typeof claims.jti === 'string' ? claims.jti : `${clientId}:${userId}`,
      };
      const handler = createMcpHandler(
        () =>
          studioServer({
            actor,
            clientId,
            approvalsAt: `${env.APP_URL}/studio/${membership.slug}/proposals`,
          }),
        { legacy: 'stateless', responseMode: 'json' },
      );
      return handler.fetch(verified);
    },
    { resource: mcpResource(env.APP_URL) },
  );
  return guarded(request);
}

export async function POST(request: Request): Promise<Response> {
  // A browser page of another site must not reach the server with a person's token.
  const foreign = originValidationResponse(request, [new URL(getEnv().APP_URL).hostname]);
  return foreign ?? answer(request);
}

/** One request, one answer: there are no sessions and no stream to open or close. */
const notAllowed = (): Response =>
  new Response('Method not allowed.', { status: 405, headers: { allow: 'POST' } });
export const GET = notAllowed;
export const DELETE = notAllowed;
