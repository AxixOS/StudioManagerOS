import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

export const ONBOARDING_STATUSES = [
  'queued',
  'reading',
  'understanding',
  'collecting',
  'composing',
  'ready',
  'refused',
  'failed',
] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

/**
 * One attempt to turn a studio's existing website into a draft of its new one.
 *
 *   queued         asked for, not begun
 *   reading        the reader is on the studio's site
 *   understanding  what was read is turned into facts
 *   collecting     photographs and the Google rating are fetched
 *   composing      the draft pages are written
 *   ready          a draft exists
 *   refused        nothing could be built, and `refusal` says exactly why
 *   failed         something of ours broke
 *
 * An attempt that did not finish still counts: the platform paid for it.
 */
export const onboardingRuns = pgTable(
  'onboarding_runs',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** The address the studio gave, tidied to its origin and path. */
    sourceUrl: text('source_url').notNull(),
    status: text('status').$type<OnboardingStatus>().notNull().default('queued'),
    /** Why nothing could be built, as a code. Only with `refused`. */
    refusal: text('refusal'),
    /** What was confirmed on the site: the facts the draft is built from. */
    facts: jsonb('facts'),
    /** What the run found and made, as counts for the result screen. */
    summary: jsonb('summary'),
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('onboarding_runs_studio_id_id_key').on(table.studioId, table.id),
    check(
      'onboarding_runs_status_is_known',
      sql`${table.status} in ('queued', 'reading', 'understanding', 'collecting', 'composing', 'ready', 'refused', 'failed')`,
    ),
    check(
      'onboarding_runs_refused_says_why',
      sql`(${table.status} = 'refused') = (${table.refusal} is not null)`,
    ),
    check(
      'onboarding_runs_finished_is_final',
      sql`(${table.finishedAt} is not null) = (${table.status} in ('ready', 'refused', 'failed'))`,
    ),
    check('onboarding_runs_source_is_web', sql`${table.sourceUrl} ~ '^https?://'`),
  ],
);

/**
 * The progress feed of a run: one fact per line, in order ("Read 12 pages",
 * "Found newborn, weddings, headshots"). A line is a code and its numbers and
 * names; the screen turns it into a sentence in the reader's language. Never
 * changed and never deleted while its run exists.
 */
export const onboardingEvents = pgTable(
  'onboarding_events',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    runId: uuid('run_id').notNull(),
    /** Its place in the feed, from 1. */
    seq: integer('seq').notNull(),
    code: text('code').notNull(),
    facts: jsonb('facts')
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('onboarding_events_studio_id_id_key').on(table.studioId, table.id),
    unique('onboarding_events_run_seq_key').on(table.runId, table.seq),
    foreignKey({
      name: 'onboarding_events_run_fk',
      columns: [table.studioId, table.runId],
      foreignColumns: [onboardingRuns.studioId, onboardingRuns.id],
    }),
    check('onboarding_events_code_is_a_name', sql`${table.code} ~ '^[a-z][a-z0-9_.-]{1,59}$'`),
    check('onboarding_events_facts_is_an_object', sql`jsonb_typeof(${table.facts}) = 'object'`),
  ],
);

/**
 * A page of the studio's own website as the reader saw it: its address, its
 * title and its text. Kept so that every fact in the draft can be held against
 * what the site really says.
 */
export const onboardingPages = pgTable(
  'onboarding_pages',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    runId: uuid('run_id').notNull(),
    url: text('url').notNull(),
    title: text('title').notNull(),
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('onboarding_pages_studio_id_id_key').on(table.studioId, table.id),
    unique('onboarding_pages_run_url_key').on(table.runId, table.url),
    foreignKey({
      name: 'onboarding_pages_run_fk',
      columns: [table.studioId, table.runId],
      foreignColumns: [onboardingRuns.studioId, onboardingRuns.id],
    }),
  ],
);
