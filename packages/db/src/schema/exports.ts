import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

/**
 * A studio's data, written out for its owner (ADR 0060): asked for by a
 * proposal the owner approves, made by a job into the private bucket, and
 * downloadable until `expires_at`.
 */
export const dataExports = pgTable(
  'data_exports',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    requestedBy: uuid('requested_by').notNull(),
    approvalId: uuid('approval_id').notNull(),
    status: text('status').$type<'building' | 'ready' | 'failed'>().notNull().default('building'),
    objectKey: text('object_key'),
    byteSize: bigint('byte_size', { mode: 'number' }),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('data_exports_studio_id_id_key').on(table.studioId, table.id),
    check('data_exports_status_is_known', sql`${table.status} in ('building', 'ready', 'failed')`),
    check(
      'data_exports_ready_has_its_file',
      sql`(${table.status} = 'ready') = (${table.objectKey} is not null and ${table.readyAt} is not null)`,
    ),
  ],
);
