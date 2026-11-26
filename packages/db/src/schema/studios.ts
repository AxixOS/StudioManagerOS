import { sql } from 'drizzle-orm';
import { char, check, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * A studio is the tenant. Every tenant-owned row points here through `studio_id`.
 *
 * Locale, time zone and currency have no defaults on purpose: the old system
 * shipped one studio's settings (Vienna, German, EUR) to every other studio.
 */
export const studios = pgTable(
  'studios',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    /** Also the DNS label of the studio's preview site, so it follows hostname rules. */
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    defaultLocale: text('default_locale').notNull(),
    timeZone: text('time_zone').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('studios_slug_is_dns_label', sql`${table.slug} ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'`),
    check('studios_currency_is_upper', sql`${table.currency} = upper(${table.currency})`),
  ],
);
