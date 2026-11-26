/** A move from the old system (ADR 0062): its runs, and which old row became which. */
import { and, asc, desc, eq, gt, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  migrationRecords,
  migrationRuns,
  type MigrationRecord,
  type MigrationRun,
} from '../schema/index.ts';

export async function insertRun(
  tx: StudioTx,
  run: { studioId: string; requestedBy: string },
): Promise<MigrationRun> {
  const rows = await tx
    .insert(migrationRuns)
    .values({ ...run, status: 'surveying' })
    .returning();
  return rows[0] as MigrationRun;
}

export async function findRun(tx: StudioTx, id: string): Promise<MigrationRun | undefined> {
  const rows = await tx.select().from(migrationRuns).where(eq(migrationRuns.id, id)).limit(1);
  return rows[0];
}

/** The run locked for this transaction: two steps of one import never write it at once. */
export async function lockRun(tx: StudioTx, id: string): Promise<MigrationRun | undefined> {
  const rows = await tx
    .select()
    .from(migrationRuns)
    .where(eq(migrationRuns.id, id))
    .limit(1)
    .for('update');
  return rows[0];
}

export async function latestRun(tx: StudioTx): Promise<MigrationRun | undefined> {
  const rows = await tx
    .select()
    .from(migrationRuns)
    .orderBy(desc(migrationRuns.createdAt), desc(migrationRuns.id))
    .limit(1);
  return rows[0];
}

export async function settleSurvey(
  tx: StudioTx,
  id: string,
  outcome: { survey: Record<string, number> } | { failure: string },
  now: Date,
): Promise<void> {
  await tx
    .update(migrationRuns)
    .set(
      'survey' in outcome
        ? { status: 'surveyed', survey: outcome.survey }
        : { status: 'failed', failure: outcome.failure, finishedAt: now },
    )
    .where(eq(migrationRuns.id, id));
}

export async function startImport(tx: StudioTx, id: string, approvalId: string): Promise<void> {
  await tx
    .update(migrationRuns)
    .set({ status: 'importing', approvalId })
    .where(eq(migrationRuns.id, id));
}

export async function finishRun(
  tx: StudioTx,
  id: string,
  outcome:
    { report: Record<string, unknown> } | { failure: string; report?: Record<string, unknown> },
  now: Date,
): Promise<void> {
  await tx
    .update(migrationRuns)
    .set(
      'failure' in outcome
        ? {
            status: 'failed',
            failure: outcome.failure,
            report: outcome.report ?? null,
            finishedAt: now,
          }
        : { status: 'done', report: outcome.report, finishedAt: now },
    )
    .where(eq(migrationRuns.id, id));
}

/** What the old rows of one table became: old id → new id, for those that were imported. */
export async function targetsOf(
  tx: StudioTx,
  sourceTable: string,
  sourceIds: readonly string[],
): Promise<Map<string, string>> {
  if (sourceIds.length === 0) return new Map();
  const rows = await tx
    .select({ sourceId: migrationRecords.sourceId, targetId: migrationRecords.targetId })
    .from(migrationRecords)
    .where(
      and(
        eq(migrationRecords.sourceTable, sourceTable),
        inArray(migrationRecords.sourceId, [...sourceIds]),
      ),
    );
  return new Map(
    rows.flatMap((row) => (row.targetId === null ? [] : [[row.sourceId, row.targetId] as const])),
  );
}

/**
 * Which of these old rows this run passes over: those imported in any run, and
 * those it met already. A row only skipped by an earlier run is tried again.
 */
export async function seenOf(
  tx: StudioTx,
  runId: string,
  sourceTable: string,
  sourceIds: readonly string[],
): Promise<Set<string>> {
  if (sourceIds.length === 0) return new Set();
  const rows = await tx
    .select({ sourceId: migrationRecords.sourceId })
    .from(migrationRecords)
    .where(
      and(
        eq(migrationRecords.sourceTable, sourceTable),
        inArray(migrationRecords.sourceId, [...sourceIds]),
        or(isNotNull(migrationRecords.targetId), eq(migrationRecords.runId, runId)),
      ),
    );
  return new Set(rows.map((row) => row.sourceId));
}

export async function insertRecord(
  tx: StudioTx,
  record: Omit<MigrationRecord, 'id' | 'createdAt'>,
): Promise<void> {
  await tx.insert(migrationRecords).values(record);
}

/** The old rows imported in any run, by old table. */
const importedIds = sql`(select r.source_table, r.source_id from migration_records r where r.target_id is not null)`;

/**
 * By old table: how many rows are imported (in any run), and how many this run
 * skipped that no run imported.
 */
export async function countRecords(
  tx: StudioTx,
  runId: string,
): Promise<{ sourceTable: string; imported: number; skipped: number }[]> {
  const rows = await tx.execute<{ source_table: string; imported: number; skipped: number }>(sql`
    select source_table,
      count(distinct source_id) filter (where target_id is not null)::int as imported,
      count(distinct source_id) filter (
        where run_id = ${runId} and skipped is not null
          and (source_table, source_id) not in ${importedIds}
      )::int as skipped
    from migration_records
    group by source_table`);
  return rows.rows.map((row) => ({
    sourceTable: row.source_table,
    imported: row.imported,
    skipped: row.skipped,
  }));
}

/** Why this run skipped rows no run imported, with how many each time. */
export async function skipsOf(
  tx: StudioTx,
  runId: string,
): Promise<{ sourceTable: string; code: string; count: number }[]> {
  const rows = await tx.execute<{ source_table: string; code: string; count: number }>(sql`
    select source_table, skipped as code, count(distinct source_id)::int as count
    from migration_records
    where run_id = ${runId} and skipped is not null
      and (source_table, source_id) not in ${importedIds}
    group by source_table, skipped`);
  return rows.rows.map((row) => ({
    sourceTable: row.source_table,
    code: row.code,
    count: row.count,
  }));
}

/** The rows of an old table imported in any run, in the order of their old ids, after one. */
export async function importedOf(
  tx: StudioTx,
  sourceTable: string,
  after: string | null,
  limit: number,
): Promise<{ sourceId: string; targetId: string }[]> {
  const rows = await tx
    .select({ sourceId: migrationRecords.sourceId, targetId: migrationRecords.targetId })
    .from(migrationRecords)
    .where(
      and(
        eq(migrationRecords.sourceTable, sourceTable),
        isNotNull(migrationRecords.targetId),
        after === null ? undefined : gt(migrationRecords.sourceId, after),
      ),
    )
    .orderBy(asc(migrationRecords.sourceId))
    .limit(limit);
  return rows.flatMap((row) =>
    row.targetId === null ? [] : [{ sourceId: row.sourceId, targetId: row.targetId }],
  );
}
