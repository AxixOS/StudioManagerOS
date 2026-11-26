/**
 * Keeping the calls to the studio's MCP servers (ADR 0057). The two routes
 * run these as the system source `mcp`: a call is kept before it runs, and
 * refused if it is over a limit, then given its outcome. The owner reads them.
 */
import { MCP_OUTCOMES, MCP_SERVERS, queries } from '@studio/db';
import { z } from 'zod';
import { defineCommand } from '../../kernel/index.ts';
import { MINUTE_MS, withinLimits } from '../domain/limits.ts';

export const mcpAdmit = defineCommand({
  name: 'mcp.admit',
  summary:
    'Keep a call to one of the studio’s MCP servers before it runs, and say whether it is within its limits.',
  input: z.strictObject({
    server: z.enum(MCP_SERVERS),
    caller: z.string().min(1).max(200),
    userId: z.uuid().nullable(),
    clientId: z.string().max(500).nullable(),
    tool: z.string().min(1).max(100),
  }),
  output: z.strictObject({ callId: z.uuid(), admitted: z.boolean() }),
  permission: 'mcp:record',
  effect: 'write',
  async handler(ctx, input) {
    const since = new Date(ctx.now.getTime() - MINUTE_MS);
    const admitted = withinLimits(input.server, {
      byCaller: await queries.mcp.callsOf(ctx.tx, input.caller, since),
      byServer: await queries.mcp.callsTo(ctx.tx, input.server, since),
    });
    const call = await queries.mcp.insertCall(ctx.tx, {
      studioId: ctx.studioId,
      ...input,
      outcome: admitted ? null : 'limited',
      now: ctx.now,
    });
    ctx.entity('mcp-call', call.id);
    return { callId: call.id, admitted };
  },
});

export const mcpSettle = defineCommand({
  name: 'mcp.settle',
  summary: 'Give a call to one of the studio’s MCP servers its outcome, once it ran.',
  input: z.strictObject({
    callId: z.uuid(),
    // Being over a limit is decided when the call is kept, never after it ran.
    outcome: z.enum(['done', 'proposed', 'refused', 'failed']),
  }),
  output: z.strictObject({ settled: z.literal(true) }),
  permission: 'mcp:record',
  effect: 'write',
  async handler(ctx, { callId, outcome }) {
    await queries.mcp.settleCall(ctx.tx, callId, outcome);
    ctx.entity('mcp-call', callId);
    return { settled: true as const };
  },
});

export const mcpCalls = defineCommand({
  name: 'mcp.calls',
  summary:
    'List the newest calls to the studio’s MCP servers: which server, who, which tool and what came of it.',
  input: z.strictObject({}),
  output: z.array(
    z.strictObject({
      server: z.enum(MCP_SERVERS),
      /** The person of a studio server's token. */
      userId: z.uuid().nullable(),
      clientId: z.string().nullable(),
      tool: z.string(),
      outcome: z.enum(MCP_OUTCOMES).nullable(),
      at: z.iso.datetime(),
    }),
  ),
  permission: 'mcp:read',
  effect: 'read',
  async handler(ctx) {
    const calls = await queries.mcp.listCalls(ctx.tx);
    // Who asked on the public server is a daily hash: it says nothing to a person, so it stays here.
    return calls.map((call) => ({
      server: call.server,
      userId: call.userId,
      clientId: call.clientId,
      tool: call.tool,
      outcome: call.outcome,
      at: call.createdAt.toISOString(),
    }));
  },
});
