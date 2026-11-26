import { sql } from 'drizzle-orm';
import { index, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

/**
 * Events waiting to be handed to the job system (ADR 0007). A command writes its
 * business rows and its outbox rows in one transaction, so an event exists if
 * and only if the change it describes was committed. A row without a studio is
 * a platform event, such as a request for a sign-in link.
 */
export const outbox = pgTable(
  'outbox',
  {
    /** Also the event id sent to the job system, which makes delivery idempotent. */
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id').references(() => studios.id),
    eventName: text('event_name').notNull(),
    /** Ids only. Jobs load the data themselves, inside the studio's context. Never changed after insert. */
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (table) => [
    unique('outbox_studio_id_id_key').on(table.studioId, table.id),
    index('outbox_unsent_idx')
      .on(table.createdAt)
      .where(sql`${table.sentAt} is null`),
  ],
);
