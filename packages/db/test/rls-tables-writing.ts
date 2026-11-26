/** The tables of AI writing (ADR 0061): tenant tables whose rows change in named columns only. */
import type { Expected } from './rls-tables.ts';

export const WRITING_TABLES: Record<string, Expected> = {
  writing_drafts: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['applied', 'applied_at', 'applied_version', 'undone_at'],
  },
  writing_versions: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['failure', 'finished_at', 'input', 'model', 'problems', 'status', 'written'],
  },
};
