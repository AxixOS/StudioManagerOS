import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { leadSources } from './offer.ts';
import { studios } from './studios.ts';

export const CLIENT_STATUSES = ['active', 'inactive'] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

/**
 * A firm a studio works for. Several of the studio's clients can belong to one
 * (ADR 0046). The old system kept a company as free text on each client, so two
 * people at one firm could not be linked.
 */
export const companies = pgTable(
  'companies',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    name: text('name').notNull(),
    /** As the company writes it: ATU12345678, DE123456789. */
    vatId: text('vat_id'),
    email: text('email'),
    phone: text('phone'),
    street: text('street'),
    postcode: text('postcode'),
    city: text('city'),
    country: text('country'),
    /** The studio's own notes. They never leave the admin. */
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('companies_studio_id_id_key').on(table.studioId, table.id),
    check('companies_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
    index('companies_name_idx').on(table.studioId, sql`lower(${table.name})`),
  ],
);

/**
 * One import of a list of clients. It names how many rows were added and how
 * many matched clients the studio already had, and it can be taken back as a
 * whole while nothing else refers to what it added.
 */
export const clientImports = pgTable(
  'client_imports',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** `{ added, matched, skipped }`: counts, never a row of the file. */
    counts: jsonb('counts').$type<Record<string, number>>().notNull(),
    importedByType: text('imported_by_type').notNull(),
    importedById: text('imported_by_id').notNull(),
    importedAt: timestamp('imported_at', { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp('undone_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('client_imports_studio_id_id_key').on(table.studioId, table.id),
  ],
);

/**
 * A person the studio works for. Who they are, how to reach them, the company
 * they belong to and where they first came from.
 *
 * `email_key` and `phone_key` are the address and the number written one way,
 * so that two spellings of one person are found (ADR 0046). They are made by
 * the command layer, from the same rules that find duplicates.
 *
 * A client merged into another stays as a row, out of every list, so that the
 * merge can be undone (`merged_into_id`).
 */
export const clients = pgTable(
  'clients',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    firstName: text('first_name').notNull().default(''),
    lastName: text('last_name').notNull().default(''),
    email: text('email'),
    emailKey: text('email_key'),
    phone: text('phone'),
    phoneKey: text('phone_key'),
    street: text('street'),
    postcode: text('postcode'),
    city: text('city'),
    country: text('country'),
    companyId: uuid('company_id'),
    leadSourceId: uuid('lead_source_id'),
    /** The studio's own notes. They never leave the admin. */
    notes: text('notes'),
    status: text('status').$type<ClientStatus>().notNull().default('active'),
    mergedIntoId: uuid('merged_into_id'),
    /** user | system (an import) | visitor (a converted enquiry keeps who wrote it) */
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    /** The import that brought the client in, so that the whole import can be taken back. */
    importId: uuid('import_id'),
    /** The client unsubscribed from the studio's marketing email (ADR 0059): none reaches them again. */
    marketingOptOutAt: timestamp('marketing_opt_out_at', { withTimezone: true }),
    /** The client was erased on request (ADR 0060): what is left are the records the law keeps. */
    erasedAt: timestamp('erased_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('clients_studio_id_id_key').on(table.studioId, table.id),
    check(
      'clients_has_a_name',
      sql`length(btrim(${table.firstName})) + length(btrim(${table.lastName})) > 0`,
    ),
    check('clients_status_is_known', sql`${table.status} in ('active', 'inactive')`),
    check(
      'clients_not_merged_into_itself',
      sql`${table.mergedIntoId} is distinct from ${table.id}`,
    ),
    foreignKey({
      name: 'clients_company_fk',
      columns: [table.studioId, table.companyId],
      foreignColumns: [companies.studioId, companies.id],
    }),
    foreignKey({
      name: 'clients_lead_source_fk',
      columns: [table.studioId, table.leadSourceId],
      foreignColumns: [leadSources.studioId, leadSources.id],
    }),
    foreignKey({
      name: 'clients_import_fk',
      columns: [table.studioId, table.importId],
      foreignColumns: [clientImports.studioId, clientImports.id],
    }),
    foreignKey({
      name: 'clients_merged_into_fk',
      columns: [table.studioId, table.mergedIntoId],
      foreignColumns: [table.studioId, table.id],
    }),
    index('clients_email_key_idx').on(table.studioId, table.emailKey),
    index('clients_phone_key_idx').on(table.studioId, table.phoneKey),
    index('clients_company_idx').on(table.studioId, table.companyId),
  ],
);

/**
 * One merge of two clients: both as they were before it, and which rows moved
 * from the one to the other. Undoing a merge puts exactly these back.
 */
export const clientMerges = pgTable(
  'client_merges',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    survivorId: uuid('survivor_id').notNull(),
    mergedId: uuid('merged_id').notNull(),
    /** The survivor's fields before the merge filled its gaps. */
    survivorBefore: jsonb('survivor_before').notNull(),
    /** The rows that were moved to the survivor, by table: `{ leads: [id, …] }`. */
    moved: jsonb('moved').$type<Record<string, string[]>>().notNull(),
    mergedByType: text('merged_by_type').notNull(),
    mergedById: text('merged_by_id').notNull(),
    mergedAt: timestamp('merged_at', { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp('undone_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('client_merges_studio_id_id_key').on(table.studioId, table.id),
    foreignKey({
      name: 'client_merges_survivor_fk',
      columns: [table.studioId, table.survivorId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    foreignKey({
      name: 'client_merges_merged_fk',
      columns: [table.studioId, table.mergedId],
      foreignColumns: [clients.studioId, clients.id],
    }),
  ],
);
