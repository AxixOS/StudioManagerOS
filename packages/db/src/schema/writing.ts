import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { pages } from './site.ts';
import { studios } from './studios.ts';

export const WRITING_KINDS = ['section', 'landing-page', 'blog-post', 'translation'] as const;
export type WritingKindValue = (typeof WRITING_KINDS)[number];

export const WRITING_STATUSES = ['writing', 'ready', 'failed'] as const;
export type WritingStatus = (typeof WRITING_STATUSES)[number];

/**
 * An AI draft for one page (ADR 0061): what was asked for, and what applying
 * it added. It lives beside the page and never in it: the page changes only
 * when a person applies a version in the editor.
 */
export const writingDrafts = pgTable(
  'writing_drafts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** The page the draft is for. */
    pageId: uuid('page_id').notNull(),
    kind: text('kind').$type<WritingKindValue>().notNull(),
    /** What the person asked for. A translation has none: its source page says it. */
    brief: text('brief'),
    /** The page a translation is made from, in the site's other language. */
    sourcePageId: uuid('source_page_id'),
    /** For a section: how many of the page's blocks it goes after. */
    after: integer('after'),
    requestedBy: uuid('requested_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** The version a person applied, and the blocks and fields it added (`Applied`). */
    appliedVersion: integer('applied_version'),
    applied: jsonb('applied'),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    undoneAt: timestamp('undone_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('writing_drafts_studio_id_id_key').on(table.studioId, table.id),
    foreignKey({
      name: 'writing_drafts_page_fk',
      columns: [table.studioId, table.pageId],
      foreignColumns: [pages.studioId, pages.id],
    }),
    foreignKey({
      name: 'writing_drafts_source_page_fk',
      columns: [table.studioId, table.sourcePageId],
      foreignColumns: [pages.studioId, pages.id],
    }),
    check(
      'writing_drafts_kind_is_known',
      sql`${table.kind} in ('section', 'landing-page', 'blog-post', 'translation')`,
    ),
    check(
      'writing_drafts_asks_for_something',
      sql`(${table.kind} = 'translation') = (${table.sourcePageId} is not null and ${table.brief} is null)`,
    ),
    check(
      'writing_drafts_applied_whole',
      sql`(${table.appliedVersion} is null) = (${table.applied} is null and ${table.appliedAt} is null)`,
    ),
    index('writing_drafts_page_idx').on(table.studioId, table.pageId, table.createdAt),
  ],
);

/**
 * One answer to a draft: the first, and one more each time the person asks to
 * write again. Every version is kept. A version is written once, by the jobs
 * app: it is ready with its blocks, or failed with a code and the guard's codes.
 */
export const writingVersions = pgTable(
  'writing_versions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    draftId: uuid('draft_id').notNull(),
    number: integer('number').notNull(),
    status: text('status').$type<WritingStatus>().notNull().default('writing'),
    /** What the model was given, kept when the job prepared the call: the guard reads the same. */
    input: jsonb('input'),
    /** Why there is no draft: `guard`, `allowance_used`, `refused`, `invalid`, `max_tokens`, `error`, … */
    failure: text('failure'),
    /** What the guard found, as its codes (`number:20`, `claim:best`, `testimonial`). */
    problems: text('problems')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** The blocks and fields that passed (`Written`). */
    written: jsonb('written'),
    model: text('model'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('writing_versions_studio_id_id_key').on(table.studioId, table.id),
    unique('writing_versions_draft_number_key').on(table.draftId, table.number),
    foreignKey({
      name: 'writing_versions_draft_fk',
      columns: [table.studioId, table.draftId],
      foreignColumns: [writingDrafts.studioId, writingDrafts.id],
    }),
    check(
      'writing_versions_status_is_known',
      sql`${table.status} in ('writing', 'ready', 'failed')`,
    ),
    check('writing_versions_number_counts', sql`${table.number} >= 1`),
    check(
      'writing_versions_ready_has_its_draft',
      sql`(${table.status} = 'ready') = (${table.written} is not null)`,
    ),
    check(
      'writing_versions_failed_says_why',
      sql`(${table.status} = 'failed') = (${table.failure} is not null)`,
    ),
    check(
      'writing_versions_finished_when_settled',
      sql`(${table.status} = 'writing') = (${table.finishedAt} is null)`,
    ),
    index('writing_versions_recent_idx').on(table.studioId, table.createdAt),
  ],
);
