import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

/**
 * Emails a preview deployment would have sent (ADR 0007). Outside production
 * nothing leaves the building: the message is stored here instead and shown in
 * the app. A row without a studio is a platform email, such as a sign-in link.
 */
export const sandboxMessages = pgTable(
  'sandbox_messages',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id').references(() => studios.id),
    /** Which template produced it, e.g. `magic-link`. */
    template: text('template').notNull(),
    toAddress: text('to_address').notNull(),
    fromAddress: text('from_address').notNull(),
    subject: text('subject').notNull(),
    html: text('html').notNull(),
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sandbox_messages_studio_id_id_key').on(table.studioId, table.id),
    index('sandbox_messages_studio_created_idx').on(table.studioId, table.createdAt),
    index('sandbox_messages_created_idx')
      .on(table.createdAt)
      .where(sql`${table.studioId} is null`),
  ],
);
