import { and, eq, gte, inArray, notInArray, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { aiUsage, type AiOutcome, type AiPayer } from '../schema/index.ts';

export type AiUsage = typeof aiUsage.$inferSelect;

export interface NewAiUsage {
  studioId: string;
  purpose: string;
  payer: AiPayer;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costMicroUsd: number;
  latencyMs: number;
  outcome: AiOutcome;
}

/** Records one call to a model. Every call is recorded, whatever became of it. */
export async function insertAiUsage(tx: StudioTx, usage: NewAiUsage): Promise<AiUsage> {
  const rows = await tx.insert(aiUsage).values(usage).returning();
  return rows[0] as AiUsage;
}

/**
 * What one payer has spent on this studio so far, in millionths of a US dollar.
 * The assistant and AI writing are paid from the monthly allowance (ADRs 0056,
 * 0061), so the other budgets leave them out.
 */
export async function spentBy(tx: StudioTx, payer: AiPayer): Promise<number> {
  const rows = await tx
    .select({ total: sql<string>`coalesce(sum(${aiUsage.costMicroUsd}), 0)` })
    .from(aiUsage)
    .where(and(eq(aiUsage.payer, payer), notInArray(aiUsage.purpose, [...ALLOWANCE_PURPOSES])));
  return Number(rows[0]?.total ?? 0);
}

/** The assistant's purpose. */
export const ASSISTANT_PURPOSE = 'assistant.chat';

/**
 * The purposes paid from a studio's monthly allowance: one pot for the
 * assistant and AI writing (plan decision 31, ADR 0061).
 */
export const ALLOWANCE_PURPOSES = [
  ASSISTANT_PURPOSE,
  'writing.section',
  'writing.landing-page',
  'writing.blog-post',
  'writing.translation',
] as const;

/** What the monthly allowance has paid for this studio since a moment, in millionths of a US dollar. */
export async function spentOnAllowanceSince(tx: StudioTx, since: Date): Promise<number> {
  const rows = await tx
    .select({ total: sql<string>`coalesce(sum(${aiUsage.costMicroUsd}), 0)` })
    .from(aiUsage)
    .where(and(inArray(aiUsage.purpose, [...ALLOWANCE_PURPOSES]), gte(aiUsage.createdAt, since)));
  return Number(rows[0]?.total ?? 0);
}

/** What one purpose has cost this studio since a moment, in millionths of a US dollar. */
export async function spentOnSince(tx: StudioTx, purpose: string, since: Date): Promise<number> {
  const rows = await tx
    .select({ total: sql<string>`coalesce(sum(${aiUsage.costMicroUsd}), 0)` })
    .from(aiUsage)
    .where(and(eq(aiUsage.purpose, purpose), gte(aiUsage.createdAt, since)));
  return Number(rows[0]?.total ?? 0);
}

/** One purpose and payer's calls since a moment: how many, and what they cost. */
export interface UsageLine {
  purpose: string;
  payer: AiPayer;
  calls: number;
  costMicroUsd: number;
}

/** Every purpose's calls for this studio since a moment, by purpose and payer. */
export async function usageSince(tx: StudioTx, since: Date): Promise<UsageLine[]> {
  const rows = await tx
    .select({
      purpose: aiUsage.purpose,
      payer: aiUsage.payer,
      calls: sql<string>`count(*)`,
      total: sql<string>`coalesce(sum(${aiUsage.costMicroUsd}), 0)`,
    })
    .from(aiUsage)
    .where(gte(aiUsage.createdAt, since))
    .groupBy(aiUsage.purpose, aiUsage.payer)
    .orderBy(aiUsage.purpose, aiUsage.payer);
  return rows.map((row) => ({
    purpose: row.purpose,
    payer: row.payer,
    calls: Number(row.calls),
    costMicroUsd: Number(row.total),
  }));
}

/** How often a purpose was called for this studio, and with what result. For tests and the result screen. */
export async function callsOf(tx: StudioTx, purpose: string): Promise<AiUsage[]> {
  return tx
    .select()
    .from(aiUsage)
    .where(and(eq(aiUsage.purpose, purpose)))
    .orderBy(aiUsage.id);
}
