/**
 * The studio MCP server's protected-resource metadata (RFC 9728, ADR 0057):
 * which authorization server signs its tokens. The auth library's MCP plugin
 * answers it; clients ask here first, with the server's path put in.
 */
import { getAuth } from '@/server/auth.ts';

export const dynamic = 'force-dynamic';

export const GET = (request: Request): Promise<Response> => getAuth().handler(request);
