/**
 * A studio's public MCP server (ADR 0057), at `/mcp` on the studio's own host.
 * Nobody signs in: a customer's AI assistant reads what the site shows and asks
 * for a time. It answers only while the studio leaves it on (plan decision 19).
 */
import { commands } from '@studio/core';
import type { McpPublicActor } from '@studio/core/kernel';
import { senderOf } from '@studio/core/leads';
import { getEnv } from '@studio/config/env';
import { createMcpHandler, originValidationResponse } from '@modelcontextprotocol/server';
import { siteVisitor } from '@/features/site/load.ts';
import { getKernel } from '@/server/kernel.ts';
import { publicServer } from '@/server/mcp/public-server.ts';

export const dynamic = 'force-dynamic';

const notHere = (): Response =>
  new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });

export async function POST(
  request: Request,
  { params }: RouteContext<'/site/[host]/mcp'>,
): Promise<Response> {
  const { host } = await params;
  const site = await siteVisitor(host);
  if (site.kind !== 'site') return notHere();
  const foreign = originValidationResponse(request, [host]);
  if (foreign !== undefined) return foreign;

  const actor: McpPublicActor = {
    kind: 'mcp-public',
    door: 'mcp-public',
    studioId: site.visitor.studioId,
    sender: senderOf(getEnv().AUTH_SECRET, request.headers, new Date()),
  };
  const said = await getKernel().run(commands.site.assistants, {}, actor);
  if (said.status !== 'done' || !said.output.answers) return notHere();

  const handler = createMcpHandler(
    () => publicServer({ actor, studioName: said.output.studioName, origin: site.origin }),
    { legacy: 'stateless', responseMode: 'json' },
  );
  return handler.fetch(request);
}

/** One request, one answer: there are no sessions and no stream to open or close. */
const notAllowed = (): Response =>
  new Response('Method not allowed.', { status: 405, headers: { allow: 'POST' } });
export const GET = notAllowed;
export const DELETE = notAllowed;
