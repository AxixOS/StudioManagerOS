/** The contract and questionnaire tables of the catalogue (ADR 0058): tenant tables whose rows change in named columns only. */
import type { Expected } from './rls-tables.ts';

export const CONTRACT_TABLES: Record<string, Expected> = {
  contract_templates: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['archived_at', 'body', 'locale', 'name', 'updated_at'],
  },
  contracts: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: [
      'appointment_id',
      'blocks',
      'body',
      'closed_at',
      'content_hash',
      'decline_reason',
      'declined_at',
      'deleted_at',
      'executed_at',
      'open_until',
      'send_approval_id',
      'sent_at',
      'status',
      'title',
      'updated_at',
      'values',
    ],
    openings: ['contract_sweeper_sees_open'],
  },
  contract_signatures: { kind: 'tenant', grants: ['INSERT', 'SELECT'] },
  contract_files: { kind: 'tenant', grants: ['INSERT', 'SELECT'] },
  questionnaires: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['archived_at', 'intro', 'questions', 'title', 'updated_at'],
  },
  questionnaire_requests: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['answered_at', 'answers', 'reminded_at'],
    openings: ['questionnaire_sweeper_sees_unreminded'],
  },
};
