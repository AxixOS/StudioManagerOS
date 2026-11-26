import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

export const SERVICE_PRICE_KINDS = ['fixed', 'from'] as const;
export type ServicePriceKind = (typeof SERVICE_PRICE_KINDS)[number];

/**
 * Something a studio offers: a kind of session, with a price if the studio
 * has stated one. Together the rows are its price list.
 *
 * A price is whole minor units plus a currency, or it is absent. There is no
 * zero that means "unknown": the old system created its products at 0 euros.
 */
export const services = pgTable(
  'services',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    name: text('name').notNull(),
    description: text('description'),
    priceKind: text('price_kind').$type<ServicePriceKind>(),
    amountMinor: integer('amount_minor'),
    currency: text('currency'),
    /** Its place in the list, lowest first. */
    position: integer('position').notNull(),
    /** Who wrote the row: a person, or the reader of the studio's old website. */
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('services_studio_id_id_key').on(table.studioId, table.id),
    check('services_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
    check(
      'services_price_kind_is_known',
      sql`${table.priceKind} is null or ${table.priceKind} in ('fixed', 'from')`,
    ),
    // A price is all three parts or none of them.
    check(
      'services_price_is_whole',
      sql`(${table.priceKind} is null and ${table.amountMinor} is null and ${table.currency} is null) or (${table.priceKind} is not null and coalesce(${table.amountMinor}, 0) > 0 and coalesce(${table.currency}, '') ~ '^[A-Z]{3}$')`,
    ),
  ],
);

/**
 * Where a studio's enquiries come from: "Google", "Instagram", a referral.
 * A name appears once per studio, whatever its capitals.
 */
export const leadSources = pgTable(
  'lead_sources',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    name: text('name').notNull(),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('lead_sources_studio_id_id_key').on(table.studioId, table.id),
    uniqueIndex('lead_sources_name_once_per_studio')
      .on(table.studioId, sql`lower(${table.name})`)
      .where(sql`${table.deletedAt} is null`),
    check('lead_sources_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
  ],
);
