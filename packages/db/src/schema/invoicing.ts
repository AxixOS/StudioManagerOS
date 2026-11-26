import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { appointments } from './booking.ts';
import { clients } from './clients.ts';
import { studios } from './studios.ts';
import { vouchers } from './vouchers.ts';

export const DOCUMENT_KINDS = ['invoice', 'credit_note', 'quote'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_STATUSES = ['draft', 'issued'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];
export const TAX_MODES = ['standard', 'small_business', 'reverse_charge'] as const;
export type TaxModeColumn = (typeof TAX_MODES)[number];
export const PAYMENT_SOURCES = ['manual', 'stripe', 'voucher'] as const;
export type PaymentSource = (typeof PAYMENT_SOURCES)[number];

/**
 * How a studio invoices (ADR 0050): the country it is taxed in, whether it is
 * a small business, whether its prices include VAT, how long a client has to
 * pay, and the account to pay into. Its name, address and UID are its legal
 * profile's: one place for them.
 */
export const invoiceSettings = pgTable(
  'invoice_settings',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    country: text('country').notNull().default('AT'),
    /** standard | small_business: reverse charge is a choice per invoice, not per studio. */
    taxMode: text('tax_mode').$type<'standard' | 'small_business'>().notNull().default('standard'),
    pricesIncludeTax: boolean('prices_include_tax').notNull().default(true),
    paymentTermsDays: integer('payment_terms_days').notNull().default(14),
    accountHolder: text('account_holder'),
    iban: text('iban'),
    bic: text('bic'),
    /**
     * The standing approval for payment reminders (ADR 0020): the proposal a
     * person approved to switch them on. Every reminder a job sends names it.
     * `null`: no reminders.
     */
    remindersApprovalId: uuid('reminders_approval_id'),
    /** The standing approval for receipts of payments through Stripe (ADR 0051). `null`: none. */
    receiptsApprovalId: uuid('receipts_approval_id'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('invoice_settings_studio_id_id_key').on(table.studioId, table.id),
    unique('invoice_settings_one_per_studio').on(table.studioId),
    check('invoice_settings_country', sql`${table.country} in ('AT', 'DE', 'GB')`),
    check('invoice_settings_tax_mode', sql`${table.taxMode} in ('standard', 'small_business')`),
    check('invoice_settings_terms', sql`${table.paymentTermsDays} between 0 and 120`),
  ],
);

/**
 * An invoice, a quote or a credit note (ADR 0008). A draft is the studio's to
 * change and has no number. Issuing gives it the next number of its series
 * and writes `snapshot`: everything the document says, as it said it. From
 * then on the database refuses any change to the row and any delete
 * (migration 00xx).
 */
export const documents = pgTable(
  'documents',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    kind: text('kind').$type<DocumentKind>().notNull(),
    status: text('status').$type<DocumentStatus>().notNull().default('draft'),
    clientId: uuid('client_id'),
    appointmentId: uuid('appointment_id'),
    /** A credit note corrects one invoice; an invoice may come from one quote. */
    correctsId: uuid('corrects_id'),
    fromQuoteId: uuid('from_quote_id'),
    locale: text('locale').notNull(),
    currency: text('currency').notNull(),
    taxMode: text('tax_mode').$type<TaxModeColumn>().notNull(),
    pricesIncludeTax: boolean('prices_include_tax').notNull(),
    discountMinor: integer('discount_minor').notNull().default(0),
    /** Whether the client's company is the recipient line (ADR 0008, the old system's switch). */
    showCompany: boolean('show_company').notNull().default(true),
    serviceFrom: date('service_from'),
    serviceUntil: date('service_until'),
    /** A quote's last day. */
    validUntil: date('valid_until'),
    /** The studio's words for the client, printed on the document. */
    note: text('note'),
    number: text('number'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    issuedBy: text('issued_by'),
    /** The day it is dated, on the studio's clock, and the day it is due. */
    issueDate: date('issue_date'),
    dueDate: date('due_date'),
    snapshot: jsonb('snapshot'),
    /** The total, kept for lists and the balance: the snapshot's own, once issued. */
    grossMinor: integer('gross_minor').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('documents_studio_id_id_key').on(table.studioId, table.id),
    unique('documents_number_per_studio').on(table.studioId, table.kind, table.number),
    check('documents_kind_is_known', sql`${table.kind} in ('invoice', 'credit_note', 'quote')`),
    check('documents_status_is_known', sql`${table.status} in ('draft', 'issued')`),
    check(
      'documents_tax_mode_is_known',
      sql`${table.taxMode} in ('standard', 'small_business', 'reverse_charge')`,
    ),
    check('documents_currency', sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check('documents_locale', sql`${table.locale} in ('de', 'en')`),
    check('documents_discount', sql`${table.discountMinor} >= 0`),
    check(
      'documents_issued_is_whole',
      sql`(${table.status} = 'issued') = (${table.number} is not null and ${table.issuedAt} is not null and ${table.snapshot} is not null and ${table.issueDate} is not null)`,
    ),
    check(
      'documents_credit_note_corrects',
      sql`(${table.kind} = 'credit_note') = (${table.correctsId} is not null)`,
    ),
    check(
      'documents_issued_is_never_deleted',
      sql`${table.deletedAt} is null or ${table.status} = 'draft'`,
    ),
    foreignKey({
      name: 'documents_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    foreignKey({
      name: 'documents_appointment_fk',
      columns: [table.studioId, table.appointmentId],
      foreignColumns: [appointments.studioId, appointments.id],
    }),
    foreignKey({
      name: 'documents_corrects_fk',
      columns: [table.studioId, table.correctsId],
      foreignColumns: [table.studioId, table.id],
    }),
    foreignKey({
      name: 'documents_from_quote_fk',
      columns: [table.studioId, table.fromQuoteId],
      foreignColumns: [table.studioId, table.id],
    }),
    index('documents_list_idx').on(table.studioId, table.kind, table.createdAt),
  ],
);

/** A line of a draft. An issued document's lines are in its snapshot, and these are frozen with it. */
export const documentLines = pgTable(
  'document_lines',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    documentId: uuid('document_id').notNull(),
    position: integer('position').notNull(),
    description: text('description').notNull(),
    quantityMilli: integer('quantity_milli').notNull().default(1000),
    unitPriceMinor: integer('unit_price_minor').notNull(),
    rateBp: integer('rate_bp').notNull(),
    discountMinor: integer('discount_minor').notNull().default(0),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('document_lines_studio_id_id_key').on(table.studioId, table.id),
    check('document_lines_quantity', sql`${table.quantityMilli} between 1 and 100000000`),
    check('document_lines_price', sql`${table.unitPriceMinor} >= 0`),
    check('document_lines_rate', sql`${table.rateBp} between 0 and 10000`),
    check('document_lines_discount', sql`${table.discountMinor} >= 0`),
    foreignKey({
      name: 'document_lines_document_fk',
      columns: [table.studioId, table.documentId],
      foreignColumns: [documents.studioId, documents.id],
    }).onDelete('cascade'),
    index('document_lines_document_idx').on(table.studioId, table.documentId, table.position),
  ],
);

/** The last number given in each series: per studio, kind and year. Gap-free, taken under a row lock. */
export const documentCounters = pgTable(
  'document_counters',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    kind: text('kind').$type<DocumentKind>().notNull(),
    year: integer('year').notNull(),
    last: integer('last').notNull(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('document_counters_studio_id_id_key').on(table.studioId, table.id),
    unique('document_counters_one_series').on(table.studioId, table.kind, table.year),
    check('document_counters_last', sql`${table.last} >= 1`),
  ],
);

/** The PDF of an issued document, made once and kept (ADR 0010): where it lies, and its SHA-256. */
export const documentFiles = pgTable(
  'document_files',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    documentId: uuid('document_id').notNull(),
    storageKey: text('storage_key').notNull(),
    sha256: text('sha256').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    madeAt: timestamp('made_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('document_files_studio_id_id_key').on(table.studioId, table.id),
    unique('document_files_one_per_document').on(table.documentId),
    check('document_files_sha256', sql`${table.sha256} ~ '^[0-9a-f]{64}$'`),
    foreignKey({
      name: 'document_files_document_fk',
      columns: [table.studioId, table.documentId],
      foreignColumns: [documents.studioId, documents.id],
    }),
  ],
);

/** Money received against an invoice (ADR 0008): by hand now, through Stripe from Phase 10. */
export const payments = pgTable(
  'payments',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    documentId: uuid('document_id').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    source: text('source').$type<PaymentSource>().notNull(),
    /** What the studio calls it: "bank transfer", "cash". */
    method: text('method').notNull(),
    reference: text('reference'),
    receivedOn: date('received_on').notNull(),
    recordedBy: text('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** A payment recorded by mistake is reversed, never deleted. */
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    /** The voucher it was paid with (ADR 0052). */
    voucherId: uuid('voucher_id'),
    /** When the client was sent a receipt for it (ADR 0051), once. */
    receiptSentAt: timestamp('receipt_sent_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('payments_studio_id_id_key').on(table.studioId, table.id),
    check('payments_amount', sql`${table.amountMinor} > 0`),
    check('payments_source_is_known', sql`${table.source} in ('manual', 'stripe', 'voucher')`),
    // A payment by voucher names the voucher it spent (ADR 0052), and only such a payment does.
    check(
      'payments_voucher_named',
      sql`(${table.source} = 'voucher') = (${table.voucherId} is not null)`,
    ),
    index('payments_voucher_idx').on(table.studioId, table.voucherId),
    foreignKey({
      name: 'payments_voucher_fk',
      columns: [table.studioId, table.voucherId],
      foreignColumns: [vouchers.studioId, vouchers.id],
    }),
    foreignKey({
      name: 'payments_document_fk',
      columns: [table.studioId, table.documentId],
      foreignColumns: [documents.studioId, documents.id],
    }),
    index('payments_document_idx').on(table.studioId, table.documentId),
    // Through Stripe, the reference is the Checkout Session: one payment each, whatever arrives twice.
    uniqueIndex('payments_stripe_once')
      .on(table.studioId, table.reference)
      .where(sql`${table.source} = 'stripe'`),
  ],
);

/** A reminder about an unpaid invoice, one per stage (ADR 0008): sent once, and said so. */
export const documentReminders = pgTable(
  'document_reminders',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    documentId: uuid('document_id').notNull(),
    /** Days from the due date: -3, 0, 7, 14. */
    stage: integer('stage').notNull(),
    balanceMinor: integer('balance_minor').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('document_reminders_studio_id_id_key').on(table.studioId, table.id),
    unique('document_reminders_once_per_stage').on(table.documentId, table.stage),
    foreignKey({
      name: 'document_reminders_document_fk',
      columns: [table.studioId, table.documentId],
      foreignColumns: [documents.studioId, documents.id],
    }),
  ],
);
