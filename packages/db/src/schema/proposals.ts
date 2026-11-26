import { sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { users } from './identity.ts';
import { studios } from './studios.ts';

export const PROPOSAL_STATUSES = ['pending', 'executed', 'dismissed', 'failed'] as const;

/**
 * A consequential command waiting for a person (ADR 0020). Anything that sends,
 * charges, deletes, publishes or issues is stored here first and runs only when
 * someone with the permission approves it in the app.
 *
 * The application role may change only the decision columns. The command, its
 * input, the hash and the preview are fixed at insert, so what a person
 * approves is exactly what runs.
 */
export const proposals = pgTable(
  'proposals',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** The command name, e.g. `member.invite`. */
    command: text('command').notNull(),
    /** The validated input, exactly as it will run. */
    input: jsonb('input').notNull(),
    /** SHA-256 over the studio, the command and the input. Re-checked before running. */
    inputHash: text('input_hash').notNull(),
    /** What the person is shown: labelled facts, no prose, so any language can render it. */
    preview: jsonb('preview').notNull(),
    status: text('status', { enum: PROPOSAL_STATUSES }).notNull().default('pending'),
    /** user | assistant | mcp-studio | mcp-public | system */
    requestedByType: text('requested_by_type').notNull(),
    requestedById: text('requested_by_id').notNull(),
    /** The front door the request came through. */
    door: text('door').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedBy: uuid('decided_by').references(() => users.id),
    /** Why it could not run, as an error code. */
    failure: text('failure'),
  },
  (table) => [
    unique('proposals_studio_id_id_key').on(table.studioId, table.id),
    check(
      'proposals_status_is_known',
      sql`${table.status} in ('pending', 'executed', 'dismissed', 'failed')`,
    ),
    index('proposals_studio_status_idx').on(table.studioId, table.status, table.createdAt),
  ],
);
