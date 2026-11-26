/** The tables of a move from the old system (ADR 0062): tenant tables, a run changes in named columns only. */
import type { Expected } from './rls-tables.ts';

export const MIGRATION_TABLES: Record<string, Expected> = {
  migration_runs: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['approval_id', 'failure', 'finished_at', 'report', 'status', 'survey'],
  },
  migration_records: { kind: 'tenant', grants: ['INSERT', 'SELECT'] },
};
