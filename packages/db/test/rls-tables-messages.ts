/** The tables of studio email, tasks and automations (ADR 0059): tenant tables whose rows change in named columns only. */
import type { Expected } from './rls-tables.ts';

export const MESSAGE_TABLES: Record<string, Expected> = {
  email_templates: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['archived_at', 'body', 'kind', 'locale', 'name', 'subject', 'updated_at'],
  },
  sequences: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['archived_at', 'enabled_approval_id', 'enabled_at', 'name', 'steps', 'updated_at'],
  },
  sequence_enrollments: { kind: 'tenant', grants: ['INSERT', 'SELECT'] },
  sequence_sends: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['outcome', 'settled_at', 'unsubscribe_token_hash'],
    openings: ['send_sweeper_sees_unsettled'],
  },
  mail_addresses: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    openings: ['mail_token_lookup'],
  },
  client_messages: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['from_address', 'subject', 'text', 'to_address'],
  },
  data_exports: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['byte_size', 'expires_at', 'object_key', 'ready_at', 'status'],
  },
  sending_domains: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['checked_at', 'provider_id', 'records', 'status', 'verified_at'],
  },
  tasks: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['assignee_id', 'client_id', 'done_at', 'due_on', 'notes', 'title', 'updated_at'],
  },
  automations: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['action', 'enabled', 'name', 'trigger', 'updated_at'],
  },
  automation_runs: { kind: 'tenant', grants: ['INSERT', 'SELECT'], updatable: ['task_id'] },
};
