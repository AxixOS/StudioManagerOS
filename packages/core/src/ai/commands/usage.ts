/**
 * The ledger of model calls (ADR 0015). `packages/ai` meters every call through
 * these two commands, as `system:jobs` inside the studio's context: a call is
 * recorded whatever became of it, and a platform-paid call may only start
 * while the studio's budget has something left.
 */
import { AI_OUTCOMES, AI_PAYERS, queries } from '@studio/db';
import { z } from 'zod';
import { defineCommand } from '../../kernel/index.ts';
import { ASSISTANT_MONTHLY_MICRO_USD, monthStart } from '../../assistant/domain/limits.ts';
import { budgetAfter, PURPOSE_NAME } from '../domain/budget.ts';

const tokens = z.int().min(0).max(100_000_000);

const budgetDto = z.strictObject({
  spentMicroUsd: z.int().min(0),
  limitMicroUsd: z.int().min(0),
  left: z.boolean(),
});

export const aiRecordUsage = defineCommand({
  name: 'ai.record-usage',
  summary: 'Record one call to a model: its purpose, who pays, what it used and what it cost.',
  input: z.strictObject({
    purpose: z.string().regex(PURPOSE_NAME).max(80),
    payer: z.enum(AI_PAYERS),
    model: z.string().min(1).max(80),
    inputTokens: tokens,
    outputTokens: tokens,
    cacheReadTokens: tokens,
    cacheWriteTokens: tokens,
    costMicroUsd: z.int().min(0).max(1_000_000_000),
    latencyMs: z.int().min(0).max(3_600_000),
    outcome: z.enum(AI_OUTCOMES),
  }),
  output: budgetDto,
  permission: 'ai:meter',
  effect: 'write',
  async handler(ctx, input) {
    const usage = await queries.ai.insertAiUsage(ctx.tx, { studioId: ctx.studioId, ...input });
    ctx.entity('ai_usage', usage.id);
    return budgetAfter(await queries.ai.spentBy(ctx.tx, 'platform'));
  },
});

/**
 * The metering view (ADR 0061): what this month's allowance has paid for, by
 * purpose and payer, and what onboarding has spent of its budget. A read for
 * the studio's people; no AI door opens it.
 */
export const aiUsage = defineCommand({
  name: 'ai.usage',
  summary:
    'Read what this studio’s AI use cost this month, by purpose and payer, with the monthly allowance and the onboarding budget.',
  input: z.strictObject({}),
  output: z.strictObject({
    since: z.iso.datetime(),
    allowance: budgetDto,
    onboarding: budgetDto,
    lines: z.array(
      z.strictObject({
        purpose: z.string(),
        payer: z.enum(AI_PAYERS),
        /** Whether the monthly allowance pays for it. */
        allowance: z.boolean(),
        calls: z.int().min(0),
        costMicroUsd: z.int().min(0),
      }),
    ),
  }),
  permission: 'ai:read',
  effect: 'read',
  async handler(ctx) {
    const since = monthStart(ctx.now);
    const spentMicroUsd = await queries.ai.spentOnAllowanceSince(ctx.tx, since);
    const pot: readonly string[] = queries.ai.ALLOWANCE_PURPOSES;
    return {
      since: since.toISOString(),
      allowance: {
        spentMicroUsd,
        limitMicroUsd: ASSISTANT_MONTHLY_MICRO_USD,
        left: spentMicroUsd < ASSISTANT_MONTHLY_MICRO_USD,
      },
      onboarding: budgetAfter(await queries.ai.spentBy(ctx.tx, 'platform')),
      lines: (await queries.ai.usageSince(ctx.tx, since)).map((line) => ({
        ...line,
        allowance: pot.includes(line.purpose),
      })),
    };
  },
});

export const aiBudget = defineCommand({
  name: 'ai.budget',
  summary:
    'Read what the platform has spent on this studio for a purpose, and whether its budget has anything left: the monthly allowance the assistant and AI writing share, or the budget of everything else.',
  input: z.strictObject({ purpose: z.string().regex(PURPOSE_NAME).max(80).optional() }),
  output: budgetDto,
  permission: 'ai:meter',
  effect: 'read',
  async handler(ctx, { purpose }) {
    if ((queries.ai.ALLOWANCE_PURPOSES as readonly string[]).includes(purpose ?? '')) {
      const spentMicroUsd = await queries.ai.spentOnAllowanceSince(ctx.tx, monthStart(ctx.now));
      return {
        spentMicroUsd,
        limitMicroUsd: ASSISTANT_MONTHLY_MICRO_USD,
        left: spentMicroUsd < ASSISTANT_MONTHLY_MICRO_USD,
      };
    }
    return budgetAfter(await queries.ai.spentBy(ctx.tx, 'platform'));
  },
});

/** The commands of model use, as the registry names them. */
export const AI_COMMANDS = { recordUsage: aiRecordUsage, budget: aiBudget, usage: aiUsage };
