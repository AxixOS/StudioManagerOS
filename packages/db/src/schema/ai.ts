import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

export const AI_PAYERS = ['platform', 'studio'] as const;
export type AiPayer = (typeof AI_PAYERS)[number];

export const AI_OUTCOMES = ['ok', 'refused', 'invalid', 'max_tokens', 'error'] as const;
export type AiOutcome = (typeof AI_OUTCOMES)[number];

/**
 * One row per call to a model (ADR 0015): what it was for, who pays, what it
 * used and what it cost at list price. Never changed and never deleted, so
 * "what did this studio's preview cost" is a sum and not a guess.
 *
 * Cost is whole millionths of a US dollar. A call costs fractions of a cent,
 * and money is never a decimal (non-negotiable 6).
 */
export const aiUsage = pgTable(
  'ai_usage',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** The named purpose, e.g. `onboarding.extract-services`. */
    purpose: text('purpose').notNull(),
    payer: text('payer').$type<AiPayer>().notNull(),
    /** The model that answered, or `fake` for the stand-in. */
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull(),
    latencyMs: integer('latency_ms').notNull(),
    outcome: text('outcome').$type<AiOutcome>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('ai_usage_studio_id_id_key').on(table.studioId, table.id),
    index('ai_usage_studio_payer_idx').on(table.studioId, table.payer),
    check('ai_usage_payer_is_known', sql`${table.payer} in ('platform', 'studio')`),
    check(
      'ai_usage_outcome_is_known',
      sql`${table.outcome} in ('ok', 'refused', 'invalid', 'max_tokens', 'error')`,
    ),
    check('ai_usage_purpose_is_a_name', sql`${table.purpose} ~ '^[a-z][a-z0-9.-]{2,79}$'`),
    check(
      'ai_usage_counts_are_not_negative',
      sql`${table.inputTokens} >= 0 and ${table.outputTokens} >= 0 and ${table.cacheReadTokens} >= 0 and ${table.cacheWriteTokens} >= 0 and ${table.costMicroUsd} >= 0 and ${table.latencyMs} >= 0`,
    ),
  ],
);
