/** The assistant's tables of the catalogue (ADR 0056): a conversation's state moves, and what was said is never changed. */
import type { Expected } from './rls-tables.ts';

export const ASSISTANT_TABLES: Record<string, Expected> = {
  assistant_conversations: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['failure', 'questions', 'state', 'tools', 'updated_at'],
  },
  assistant_messages: { kind: 'tenant', grants: ['INSERT', 'SELECT'] },
};
