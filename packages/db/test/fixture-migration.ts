/**
 * The migration rows of a fixture studio (ADR 0062): a finished run that
 * imported one client and skipped another.
 */
import { queries, type StudioTx } from '../src/index.ts';

export async function fixtureMigration(
  tx: StudioTx,
  f: { studioId: string; ownerId: string; clientId: string; approvalId: string; now: Date },
): Promise<void> {
  const run = await queries.migration.insertRun(tx, {
    studioId: f.studioId,
    requestedBy: f.ownerId,
  });
  await queries.migration.settleSurvey(tx, run.id, { survey: { clients: 2 } }, f.now);
  await queries.migration.startImport(tx, run.id, f.approvalId);
  await queries.migration.insertRecord(tx, {
    studioId: f.studioId,
    runId: run.id,
    sourceTable: 'crm_clients',
    sourceId: 'old-1',
    targetId: f.clientId,
    skipped: null,
  });
  await queries.migration.insertRecord(tx, {
    studioId: f.studioId,
    runId: run.id,
    sourceTable: 'crm_clients',
    sourceId: 'old-2',
    targetId: null,
    skipped: 'no_name',
  });
  await queries.migration.finishRun(
    tx,
    run.id,
    { report: { clients: { imported: 1, skipped: 1 } } },
    f.now,
  );
}
