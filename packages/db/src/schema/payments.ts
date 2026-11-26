import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { documents, payments } from './invoicing.ts';
import { printOrders } from './prints.ts';
import { voucherOrders } from './vouchers.ts';
import { studios } from './studios.ts';

export const CARD_PAYMENT_STATES = ['inactive', 'pending', 'active'] as const;
export type CardPaymentState = (typeof CARD_PAYMENT_STATES)[number];
export const CHECKOUT_STATUSES = ['requested', 'open', 'paid', 'expired', 'failed'] as const;
export type CheckoutStatus = (typeof CHECKOUT_STATUSES)[number];
export const REFUND_STATUSES = ['requested', 'pending', 'succeeded', 'failed'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

/**
 * A studio's own Stripe account (ADRs 0009, 0051): its id and whether it can
 * take cards, nothing secret. While the owner is being sent to Stripe's
 * onboarding, the link a job made waits here for a few minutes.
 */
export const stripeAccounts = pgTable(
  'stripe_accounts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** `acct_…`, once the job made it. */
    accountId: text('account_id'),
    cardPayments: text('card_payments').$type<CardPaymentState>().notNull().default('inactive'),
    /** How many things Stripe still asks of the studio before it can take cards. */
    requirementsDue: integer('requirements_due').notNull().default(0),
    /** A person asked for an onboarding link, and the job has not made it yet. */
    linkRequestedAt: timestamp('link_requested_at', { withTimezone: true }),
    onboardingUrl: text('onboarding_url'),
    onboardingUrlExpiresAt: timestamp('onboarding_url_expires_at', { withTimezone: true }),
    /** Why the last call failed, as a code. */
    failure: text('failure'),
    connectedBy: text('connected_by').notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('stripe_accounts_studio_id_id_key').on(table.studioId, table.id),
    unique('stripe_accounts_one_per_studio').on(table.studioId),
    unique('stripe_accounts_account_id_key').on(table.accountId),
    check(
      'stripe_accounts_card_payments_is_known',
      sql`${table.cardPayments} in ('inactive', 'pending', 'active')`,
    ),
  ],
);

/**
 * A client asked to pay an invoice (ADR 0051): the balance at that moment, and
 * the Checkout Session a job made for it. While one is open for a balance,
 * pressing "Pay" again finds it instead of making another.
 */
export const checkouts = pgTable(
  'checkouts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** The invoice it pays, or the voucher order (ADR 0052): one of the two. */
    documentId: uuid('document_id'),
    voucherOrderId: uuid('voucher_order_id'),
    /** A print order it pays (ADR 0055). A checkout pays exactly one thing. */
    printOrderId: uuid('print_order_id'),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    /** How many times the invoice's balance had changed when it was asked: part of its key. */
    balanceVersion: integer('balance_version').notNull(),
    status: text('status').$type<CheckoutStatus>().notNull().default('requested'),
    /** Where Stripe sends the client back to, sealed: it carries the client's link. */
    sealedReturn: text('sealed_return').notNull(),
    sessionId: text('session_id'),
    url: text('url'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    paymentIntentId: text('payment_intent_id'),
    /** The payment it ended in, once. */
    paymentId: uuid('payment_id'),
    failure: text('failure'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('checkouts_studio_id_id_key').on(table.studioId, table.id),
    unique('checkouts_session_id_key').on(table.sessionId),
    unique('checkouts_one_payment').on(table.studioId, table.paymentId),
    check('checkouts_amount', sql`${table.amountMinor} > 0`),
    check(
      'checkouts_pays_one_thing',
      sql`num_nonnulls(${table.documentId}, ${table.voucherOrderId}, ${table.printOrderId}) = 1`,
    ),
    foreignKey({
      name: 'checkouts_print_order_fk',
      columns: [table.studioId, table.printOrderId],
      foreignColumns: [printOrders.studioId, printOrders.id],
    }),
    foreignKey({
      name: 'checkouts_voucher_order_fk',
      columns: [table.studioId, table.voucherOrderId],
      foreignColumns: [voucherOrders.studioId, voucherOrders.id],
    }),
    check(
      'checkouts_status_is_known',
      sql`${table.status} in ('requested', 'open', 'paid', 'expired', 'failed')`,
    ),
    foreignKey({
      name: 'checkouts_document_fk',
      columns: [table.studioId, table.documentId],
      foreignColumns: [documents.studioId, documents.id],
    }),
    foreignKey({
      name: 'checkouts_payment_fk',
      columns: [table.studioId, table.paymentId],
      foreignColumns: [payments.studioId, payments.id],
    }),
    index('checkouts_document_idx').on(table.studioId, table.documentId),
  ],
);

/**
 * An event from Stripe, kept once (ADR 0009): what it said that matters here,
 * checked against a schema, never the whole object with the client's details.
 */
export const stripeEvents = pgTable(
  'stripe_events',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    accountId: text('account_id').notNull(),
    /** `evt_…`, or `reconcile:…` for what the reconciliation read from Stripe itself. */
    eventId: text('event_id').notNull(),
    type: text('type').notNull(),
    facts: jsonb('facts').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    /** What processing it did, as a code. */
    outcome: text('outcome'),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('stripe_events_studio_id_id_key').on(table.studioId, table.id),
    unique('stripe_events_once').on(table.accountId, table.eventId),
  ],
);

/**
 * Money given back for a payment through Stripe (ADR 0051). A person approved
 * it; the credit note it ends in is issued under the same approval.
 */
export const refunds = pgTable(
  'refunds',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** The payment of an invoice it gives back, or the voucher order (ADR 0052). */
    paymentId: uuid('payment_id'),
    documentId: uuid('document_id'),
    voucherOrderId: uuid('voucher_order_id'),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    status: text('status').$type<RefundStatus>().notNull().default('requested'),
    stripeRefundId: text('stripe_refund_id'),
    approvalId: uuid('approval_id').notNull(),
    creditNoteId: uuid('credit_note_id'),
    failure: text('failure'),
    requestedBy: text('requested_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('refunds_studio_id_id_key').on(table.studioId, table.id),
    unique('refunds_stripe_refund_id_key').on(table.stripeRefundId),
    check('refunds_amount', sql`${table.amountMinor} > 0`),
    check(
      'refunds_gives_back_one_thing',
      sql`(${table.paymentId} is not null and ${table.documentId} is not null and ${table.voucherOrderId} is null) or (${table.paymentId} is null and ${table.documentId} is null and ${table.voucherOrderId} is not null)`,
    ),
    foreignKey({
      name: 'refunds_voucher_order_fk',
      columns: [table.studioId, table.voucherOrderId],
      foreignColumns: [voucherOrders.studioId, voucherOrders.id],
    }),
    check(
      'refunds_status_is_known',
      sql`${table.status} in ('requested', 'pending', 'succeeded', 'failed')`,
    ),
    foreignKey({
      name: 'refunds_payment_fk',
      columns: [table.studioId, table.paymentId],
      foreignColumns: [payments.studioId, payments.id],
    }),
    foreignKey({
      name: 'refunds_document_fk',
      columns: [table.studioId, table.documentId],
      foreignColumns: [documents.studioId, documents.id],
    }),
    foreignKey({
      name: 'refunds_credit_note_fk',
      columns: [table.studioId, table.creditNoteId],
      foreignColumns: [documents.studioId, documents.id],
    }),
    index('refunds_payment_idx').on(table.studioId, table.paymentId),
  ],
);

/**
 * The client's link to an invoice (ADR 0051): only the hash of its token. A new
 * send makes a new token, and the one before stops working.
 */
export const documentShares = pgTable(
  'document_shares',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    documentId: uuid('document_id').notNull(),
    /** The proposal a person approved to send it. */
    approvalId: uuid('approval_id').notNull(),
    tokenHash: text('token_hash'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('document_shares_studio_id_id_key').on(table.studioId, table.id),
    unique('document_shares_token_hash_key').on(table.tokenHash),
    unique('document_shares_one_per_document').on(table.studioId, table.documentId),
    foreignKey({
      name: 'document_shares_document_fk',
      columns: [table.studioId, table.documentId],
      foreignColumns: [documents.studioId, documents.id],
    }),
  ],
);
