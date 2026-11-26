/** The planting attempts of a move from the old system (ADR 0062): each must be refused by row-level security. */
import { schema, type Database } from '../src/index.ts';

const PLANTED = '01890000-0000-7000-8000-000000000001';

export const migrationPlantings = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  migration_runs: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.migrationRuns)
        .values({ studioId: B, status: 'surveying', requestedBy: PLANTED }),
    ),
  migration_records: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.migrationRecords).values({
        studioId: B,
        runId: PLANTED,
        sourceTable: 'crm_clients',
        sourceId: 'planted',
        targetId: PLANTED,
        skipped: null,
      }),
    ),
});
