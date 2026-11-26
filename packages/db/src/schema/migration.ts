import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

export const MIGRATION_STATUSES = ['surveying', 'surveyed', 'importing', 'done', 'failed'] as const;
export type MigrationStatus = (typeof MIGRATION_STATUSES)[number];

/**
 * One move of a studio from the old system (ADR 0062): what its old database
 * and its content pack hold, counted before anything is written, and what was
 * imported of it. The import runs under the approval of one proposal.
 */
export const migrationRuns = pgTable(
  'migration_runs',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    status: text('status').$type<MigrationStatus>().notNull(),
    requestedBy: uuid('requested_by').notNull(),
    /** What the source holds, by kind: `{ "clients": 412, … }`. Counted by the jobs app. */
    survey: jsonb('survey'),
    /** What was imported and skipped, by kind, with the codes of what was skipped. */
    report: jsonb('report'),
    /** Why the run stopped, as a code. */
    failure: text('failure'),
    /** The approved proposal the import runs under. */
    approvalId: uuid('approval_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('migration_runs_studio_id_id_key').on(table.studioId, table.id),
    check(
      'migration_runs_status_is_known',
      sql`${table.status} in ('surveying', 'surveyed', 'importing', 'done', 'failed')`,
    ),
    // An import never runs without the approval it runs under.
    check(
      'migration_runs_import_is_approved',
      sql`${table.status} not in ('importing', 'done') or ${table.approvalId} is not null`,
    ),
    check(
      'migration_runs_survey_is_an_object',
      sql`${table.survey} is null or jsonb_typeof(${table.survey}) = 'object'`,
    ),
    check(
      'migration_runs_report_is_an_object',
      sql`${table.report} is null or jsonb_typeof(${table.report}) = 'object'`,
    ),
    index('migration_runs_newest').on(table.studioId, table.createdAt),
  ],
);

/**
 * Which row of the old system became which row here (ADR 0062), per run. It
 * makes an import safe to run again: a row imported in any run is passed over,
 * one only skipped is tried again. It is how an imported invoice finds its client.
 */
export const migrationRecords = pgTable(
  'migration_records',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    runId: uuid('run_id').notNull(),
    /** The old table and the row's id there, as text: some old ids are numbers. */
    sourceTable: text('source_table').notNull(),
    sourceId: text('source_id').notNull(),
    /** The row it became here, or `null` when it was skipped, with the code why. */
    targetId: uuid('target_id'),
    skipped: text('skipped'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('migration_records_studio_id_id_key').on(table.studioId, table.id),
    // Once per run: a row skipped in one run is tried again in the next, one imported is not.
    unique('migration_records_once_per_run').on(
      table.studioId,
      table.runId,
      table.sourceTable,
      table.sourceId,
    ),
    foreignKey({
      name: 'migration_records_run_fk',
      columns: [table.studioId, table.runId],
      foreignColumns: [migrationRuns.studioId, migrationRuns.id],
    }),
    check(
      'migration_records_target_or_skip',
      sql`(${table.targetId} is null) <> (${table.skipped} is null)`,
    ),
    check(
      'migration_records_table_is_a_name',
      sql`${table.sourceTable} ~ '^[a-z][a-z0-9_]{0,62}$'`,
    ),
  ],
);

export type MigrationRun = typeof migrationRuns.$inferSelect;
export type MigrationRecord = typeof migrationRecords.$inferSelect;
