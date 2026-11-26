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
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

export const VOUCHER_KINDS = ['session', 'value'] as const;
export type VoucherKind = (typeof VOUCHER_KINDS)[number];
export const VOUCHER_ORDER_STATUSES = ['requested', 'paid', 'refunded', 'failed'] as const;
export type VoucherOrderStatus = (typeof VOUCHER_ORDER_STATUSES)[number];
export const COUPON_KINDS = ['percent', 'amount'] as const;
export type CouponKind = (typeof COUPON_KINDS)[number];

/**
 * What a studio sells as a voucher (ADR 0052): a named session at a price with
 * its VAT rate, or a value from the amounts it offers. How long a voucher of it
 * is valid is the studio's choice; none by default.
 */
export const voucherProducts = pgTable(
  'voucher_products',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    kind: text('kind').$type<VoucherKind>().notNull(),
    name: text('name').notNull(),
    description: text('description'),
    currency: text('currency').notNull(),
    /** A session voucher's price, with VAT. */
    priceMinor: integer('price_minor'),
    /** A session voucher's VAT rate, in basis points: it is taxed when sold. */
    rateBp: integer('rate_bp'),
    /** The amounts a value voucher is offered in, smallest first. */
    amounts: jsonb('amounts').$type<number[]>(),
    /** Months a voucher of it is valid; `null`: no end date. */
    validityMonths: integer('validity_months'),
    /** Offered on the site. */
    onSale: boolean('on_sale').notNull().default(false),
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('voucher_products_studio_id_id_key').on(table.studioId, table.id),
    check('voucher_products_kind_is_known', sql`${table.kind} in ('session', 'value')`),
    check('voucher_products_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
    check('voucher_products_currency', sql`${table.currency} ~ '^[A-Z]{3}$'`),
    // A session voucher has a price and a rate; a value voucher has amounts.
    check(
      'voucher_products_shape',
      sql`(${table.kind} = 'session' and ${table.priceMinor} > 0 and ${table.rateBp} >= 0 and ${table.amounts} is null) or (${table.kind} = 'value' and ${table.priceMinor} is null and ${table.rateBp} is null and jsonb_typeof(${table.amounts}) = 'array')`,
    ),
    check(
      'voucher_products_validity',
      sql`${table.validityMonths} is null or ${table.validityMonths} between 1 and 360`,
    ),
  ],
);

/**
 * A code that takes something off a voucher order (ADR 0052), checked on the
 * server. Its uses are counted under a lock on its row.
 */
export const coupons = pgTable(
  'coupons',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** As the studio chose it, kept in one spelling: upper case, letters and digits. */
    code: text('code').notNull(),
    kind: text('kind').$type<CouponKind>().notNull(),
    /** Basis points for a percentage, minor units for an amount. */
    value: integer('value').notNull(),
    currency: text('currency'),
    maxUses: integer('max_uses'),
    validFrom: date('valid_from'),
    validUntil: date('valid_until'),
    /** The products it applies to; `null`: all. */
    productIds: jsonb('product_ids').$type<string[]>(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('coupons_studio_id_id_key').on(table.studioId, table.id),
    unique('coupons_code_once').on(table.studioId, table.code),
    check('coupons_code_spelling', sql`${table.code} ~ '^[A-Z0-9]{3,32}$'`),
    check('coupons_kind_is_known', sql`${table.kind} in ('percent', 'amount')`),
    check(
      'coupons_value',
      sql`(${table.kind} = 'percent' and ${table.value} between 1 and 10000 and ${table.currency} is null) or (${table.kind} = 'amount' and ${table.value} > 0 and ${table.currency} ~ '^[A-Z]{3}$')`,
    ),
    check('coupons_max_uses', sql`${table.maxUses} is null or ${table.maxUses} > 0`),
  ],
);

/**
 * A voucher bought on the studio's site (ADR 0052): what was chosen, what it
 * costs after any coupon, and, for a session voucher, the VAT of its sale.
 */
export const voucherOrders = pgTable(
  'voucher_orders',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    productId: uuid('product_id').notNull(),
    kind: text('kind').$type<VoucherKind>().notNull(),
    productName: text('product_name').notNull(),
    /** What the voucher is worth. */
    valueMinor: integer('value_minor').notNull(),
    /** What the buyer pays: the value less any coupon. */
    priceMinor: integer('price_minor').notNull(),
    currency: text('currency').notNull(),
    /** A session voucher's sale is taxed (single-purpose); a value voucher's is not. */
    rateBp: integer('rate_bp'),
    netMinor: integer('net_minor'),
    taxMinor: integer('tax_minor'),
    couponId: uuid('coupon_id'),
    discountMinor: integer('discount_minor').notNull().default(0),
    buyerName: text('buyer_name').notNull(),
    buyerEmail: text('buyer_email').notNull(),
    recipientName: text('recipient_name'),
    recipientEmail: text('recipient_email'),
    message: text('message'),
    /** For a gift: the day the recipient gets it. */
    sendOn: date('send_on'),
    locale: text('locale').notNull(),
    validityMonths: integer('validity_months'),
    status: text('status').$type<VoucherOrderStatus>().notNull().default('requested'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('voucher_orders_studio_id_id_key').on(table.studioId, table.id),
    check(
      'voucher_orders_status_is_known',
      sql`${table.status} in ('requested', 'paid', 'refunded', 'failed')`,
    ),
    check('voucher_orders_amounts', sql`${table.valueMinor} > 0 and ${table.priceMinor} > 0`),
    foreignKey({
      name: 'voucher_orders_product_fk',
      columns: [table.studioId, table.productId],
      foreignColumns: [voucherProducts.studioId, voucherProducts.id],
    }),
    foreignKey({
      name: 'voucher_orders_coupon_fk',
      columns: [table.studioId, table.couponId],
      foreignColumns: [coupons.studioId, coupons.id],
    }),
    index('voucher_orders_coupon_idx').on(table.studioId, table.couponId),
  ],
);

/**
 * A voucher, once its order is paid (ADR 0052): the hash of its code and its
 * last four characters, never the code itself. What is left of it is its value
 * less the payments it made.
 */
export const vouchers = pgTable(
  'vouchers',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    orderId: uuid('order_id').notNull(),
    kind: text('kind').$type<VoucherKind>().notNull(),
    codeHash: text('code_hash').notNull(),
    codeHint: text('code_hint').notNull(),
    valueMinor: integer('value_minor').notNull(),
    currency: text('currency').notNull(),
    /** The last day it can be used; `null`: no end date. */
    validUntil: date('valid_until'),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    /** When its email went out, to the buyer and, for a gift, to the recipient. */
    sentAt: timestamp('sent_at', { withTimezone: true }),
    giftSentAt: timestamp('gift_sent_at', { withTimezone: true }),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('vouchers_studio_id_id_key').on(table.studioId, table.id),
    unique('vouchers_one_per_order').on(table.studioId, table.orderId),
    unique('vouchers_code_once').on(table.codeHash),
    foreignKey({
      name: 'vouchers_order_fk',
      columns: [table.studioId, table.orderId],
      foreignColumns: [voucherOrders.studioId, voucherOrders.id],
    }),
  ],
);
