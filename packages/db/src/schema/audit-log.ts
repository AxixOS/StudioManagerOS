import { sql } from 'drizzle-orm';
import {
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { proposals } from './proposals.ts';
import { studios } from './studios.ts';

/**
 * Who did what, through which front door. Append-only: the application role may
 * insert and read, never update or delete. The command layer writes one entry
 * per command (ADR 0020). A row without a studio is a platform event, such as
 * a sign-in.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id').references(() => studios.id),
    /** user | assistant | mcp-studio | mcp-public | visitor | system */
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id'),
    /** ui | assistant | mcp-studio | mcp-public | site | system */
    door: text('door').notNull(),
    /** The command name, e.g. `invoice.issue`. */
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: uuid('entity_id'),
    /** ok | proposed | dismissed | denied | invalid | failed */
    outcome: text('outcome').notNull(),
    /** Set when the entry belongs to a proposal: its creation, approval or dismissal. */
    proposalId: uuid('proposal_id'),
    durationMs: integer('duration_ms'),
    /** Redacted input or diff. Never secrets, never free text typed by a client. */
    detail: jsonb('detail')
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('audit_log_studio_id_id_key').on(table.studioId, table.id),
    index('audit_log_studio_created_idx').on(table.studioId, table.createdAt),
    foreignKey({
      name: 'audit_log_proposal_fk',
      columns: [table.studioId, table.proposalId],
      foreignColumns: [proposals.studioId, proposals.id],
    }),
  ],
);
