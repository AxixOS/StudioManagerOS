import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

/** Hostnames a studio's public site and client portal answer on. */
export const domains = pgTable(
  'domains',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    host: text('host').notNull().unique(),
    /** `subdomain` of the platform's sites domain, or the studio's own `custom` domain. */
    kind: text('kind', { enum: ['subdomain', 'custom'] }).notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Lets other tenant tables reference (studio_id, id), so a row can never
    // point at another studio's domain (ADR 0005).
    unique('domains_studio_id_id_key').on(table.studioId, table.id),
    check('domains_host_is_lowercase', sql`${table.host} = lower(${table.host})`),
    check('domains_kind_is_known', sql`${table.kind} in ('subdomain', 'custom')`),
    uniqueIndex('domains_one_primary_per_studio')
      .on(table.studioId)
      .where(sql`${table.isPrimary}`),
  ],
);
