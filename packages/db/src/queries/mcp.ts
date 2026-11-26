/**
 * The calls to a studio's MCP servers (ADR 0057): kept as they arrive, given
 * their outcome once they ran, and counted for the limits.
 */
import { and, count, desc, eq, gte } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { mcpCalls, type McpOutcome, type McpServer } from '../schema/index.ts';

export type McpCall = typeof mcpCalls.$inferSelect;

export async function insertCall(
  tx: StudioTx,
  call: {
    studioId: string;
    server: McpServer;
    caller: string;
    userId: string | null;
    clientId: string | null;
    tool: string;
    outcome: McpOutcome | null;
    now: Date;
  },
): Promise<McpCall> {
  const { now, ...values } = call;
  const rows = await tx
    .insert(mcpCalls)
    .values({ ...values, createdAt: now })
    .returning();
  return rows[0] as McpCall;
}

export async function settleCall(tx: StudioTx, id: string, outcome: McpOutcome): Promise<void> {
  await tx.update(mcpCalls).set({ outcome }).where(eq(mcpCalls.id, id));
}

/** How many calls one caller made since a moment, limited ones included. */
export async function callsOf(tx: StudioTx, caller: string, since: Date): Promise<number> {
  const rows = await tx
    .select({ n: count() })
    .from(mcpCalls)
    .where(and(eq(mcpCalls.caller, caller), gte(mcpCalls.createdAt, since)));
  return rows[0]?.n ?? 0;
}

/** How many calls one of the studio's servers took since a moment. */
export async function callsTo(tx: StudioTx, server: McpServer, since: Date): Promise<number> {
  const rows = await tx
    .select({ n: count() })
    .from(mcpCalls)
    .where(and(eq(mcpCalls.server, server), gte(mcpCalls.createdAt, since)));
  return rows[0]?.n ?? 0;
}

/** The studio's newest calls, for the owner. */
export async function listCalls(tx: StudioTx, limit = 200): Promise<McpCall[]> {
  return tx.select().from(mcpCalls).orderBy(desc(mcpCalls.createdAt)).limit(limit);
}
