/**
 * The authorization server's metadata (RFC 8414) for the studio MCP server
 * (ADR 0057). Its issuer has a path (`/api/auth`), so clients look for it here,
 * with the path put in after the well-known part.
 */
import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { getAuth } from '@/server/auth.ts';

export const dynamic = 'force-dynamic';

export const GET = (request: Request): Promise<Response> =>
  oauthProviderAuthServerMetadata(getAuth())(request);
