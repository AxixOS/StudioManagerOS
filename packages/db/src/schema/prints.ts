import { sql } from 'drizzle-orm';
import {
  boolean,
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
import { galleries } from './galleries.ts';
import { assets } from './media.ts';
import { portalViewers } from './portal.ts';
import { studios } from './studios.ts';

export const LAB_ACCOUNT_STATUSES = ['connecting', 'connected', 'failed'] as const;
export type LabAccountStatus = (typeof LAB_ACCOUNT_STATUSES)[number];
export const PRINT_ORDER_STATUSES = [
  'awaiting_payment',
  'paid',
  'placing',
  'placed',
  'accepted',
  'rejected',
  'shipped',
  'cancelled',
  'failed',
] as const;
export type PrintOrderStatus = (typeof PRINT_ORDER_STATUSES)[number];

/**
 * The studio's own account at its print lab (ADR 0055): WHCC for now. Its key
 * is sealed the moment it is typed and opened only in the jobs app, and so is
 * the signing secret of the event subscription the jobs app registers.
 */
export const labAccounts = pgTable(
  'lab_accounts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    lab: text('lab').notNull().default('whcc'),
    sealedKey: text('sealed_key').notNull(),
    status: text('status').$type<LabAccountStatus>().notNull().default('connecting'),
    /** Why connecting failed, as a code. */
    failure: text('failure'),
    /** The random name of this account in the webhook's address: never an id. */
    webhookRef: text('webhook_ref').notNull(),
    subscriptionId: text('subscription_id'),
    sealedSigningSecret: text('sealed_signing_secret'),
    connectedBy: text('connected_by').notNull(),
    connectedAt: timestamp('connected_at', { withTimezone: true }),
    catalogueReadAt: timestamp('catalogue_read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('lab_accounts_studio_id_id_key').on(table.studioId, table.id),
    unique('lab_accounts_one_per_studio').on(table.studioId, table.lab),
    unique('lab_accounts_webhook_ref').on(table.webhookRef),
    check('lab_accounts_lab_is_known', sql`${table.lab} in ('whcc')`),
    check('lab_accounts_webhook_ref_is_a_token', sql`${table.webhookRef} ~ '^[a-f0-9]{32}$'`),
    check(
      'lab_accounts_status_is_known',
      sql`${table.status} in ('connecting', 'connected', 'failed')`,
    ),
    check(
      'lab_accounts_failed_says_why',
      sql`(${table.status} = 'failed') = (${table.failure} is not null)`,
    ),
  ],
);

/** What the lab offers, as the jobs app last read it: products and their sizes. */
export const printCatalogue = pgTable(
  'print_catalogue',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    lab: text('lab').notNull(),
    productRef: text('product_ref').notNull(),
    name: text('name').notNull(),
    category: text('category'),
    /** The sizes it is made in: [{ id, label, width, height }], as the lab names them. */
    sizes: jsonb('sizes').notNull(),
    readAt: timestamp('read_at', { withTimezone: true }).notNull(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('print_catalogue_studio_id_id_key').on(table.studioId, table.id),
    unique('print_catalogue_once').on(table.studioId, table.lab, table.productRef),
    check('print_catalogue_sizes_is_a_list', sql`jsonb_typeof(${table.sizes}) = 'array'`),
  ],
);

/**
 * A print the studio sells: one lab product in one size, at the studio's own
 * price (Matt, 23 Nov 2026). The lab's price is kept beside it for the admin
 * only, and never leaves it.
 */
export const printProducts = pgTable(
  'print_products',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    lab: text('lab').notNull(),
    productRef: text('product_ref').notNull(),
    sizeId: text('size_id').notNull(),
    name: text('name').notNull(),
    sizeLabel: text('size_label').notNull(),
    priceMinor: integer('price_minor').notNull(),
    currency: text('currency').notNull(),
    labPriceMinor: integer('lab_price_minor'),
    labPriceAt: timestamp('lab_price_at', { withTimezone: true }),
    onSale: boolean('on_sale').notNull().default(true),
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('print_products_studio_id_id_key').on(table.studioId, table.id),
    check('print_products_price', sql`${table.priceMinor} > 0`),
    check('print_products_currency', sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check('print_products_name', sql`length(btrim(${table.name})) > 0`),
  ],
);

/** The studio's terms for prints: one shipping fee per order, one tax rate, the label's return address. */
export const printSettings = pgTable(
  'print_settings',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    shippingMinor: integer('shipping_minor').notNull().default(0),
    /** Basis points; 0 is allowed. ⚖ for the adviser. */
    taxBp: integer('tax_bp').notNull().default(0),
    returnAddress: jsonb('return_address'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('print_settings_studio_id_id_key').on(table.studioId, table.id),
    unique('print_settings_one_per_studio').on(table.studioId),
    check('print_settings_shipping', sql`${table.shippingMinor} >= 0`),
    check('print_settings_tax', sql`${table.taxBp} between 0 and 5000`),
  ],
);

/**
 * A print a viewer ordered of a gallery's photograph (ADR 0055): what, how
 * many, at what price, to which address, and where it is at the lab. Priced by
 * the command, paid before it is placed, placed once.
 */
export const printOrders = pgTable(
  'print_orders',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    galleryId: uuid('gallery_id').notNull(),
    viewerId: uuid('viewer_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    productId: uuid('product_id').notNull(),
    lab: text('lab').notNull(),
    productRef: text('product_ref').notNull(),
    sizeId: text('size_id').notNull(),
    name: text('name').notNull(),
    sizeLabel: text('size_label').notNull(),
    quantity: integer('quantity').notNull(),
    unitMinor: integer('unit_minor').notNull(),
    shippingMinor: integer('shipping_minor').notNull(),
    taxBp: integer('tax_bp').notNull(),
    taxMinor: integer('tax_minor').notNull(),
    totalMinor: integer('total_minor').notNull(),
    currency: text('currency').notNull(),
    shipTo: jsonb('ship_to').notNull(),
    locale: text('locale').notNull(),
    status: text('status').$type<PrintOrderStatus>().notNull().default('awaiting_payment'),
    /**
     * The lab's configured product this order is placed from. Building one is not
     * idempotent at WHCC, so a retry places the one already built, and its key holds.
     */
    labBuildId: text('lab_build_id'),
    submissionId: text('submission_id'),
    labOrderId: text('lab_order_id'),
    carrier: text('carrier'),
    trackingNumber: text('tracking_number'),
    trackingUrl: text('tracking_url'),
    failure: text('failure'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    placedAt: timestamp('placed_at', { withTimezone: true }),
    shippedAt: timestamp('shipped_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('print_orders_studio_id_id_key').on(table.studioId, table.id),
    unique('print_orders_submission_once').on(table.studioId, table.submissionId),
    check(
      'print_orders_status_is_known',
      sql`${table.status} in ('awaiting_payment', 'paid', 'placing', 'placed', 'accepted', 'rejected', 'shipped', 'cancelled', 'failed')`,
    ),
    check('print_orders_quantity', sql`${table.quantity} between 1 and 20`),
    check(
      'print_orders_total',
      sql`${table.totalMinor} = ${table.unitMinor} * ${table.quantity} + ${table.shippingMinor} + ${table.taxMinor} and ${table.totalMinor} > 0`,
    ),
    // An order that reached the lab says which submission it is.
    check(
      'print_orders_placed_names_its_submission',
      sql`${table.status} in ('awaiting_payment', 'paid', 'placing', 'failed') or ${table.submissionId} is not null`,
    ),
    foreignKey({
      name: 'print_orders_gallery_fk',
      columns: [table.studioId, table.galleryId],
      foreignColumns: [galleries.studioId, galleries.id],
    }),
    foreignKey({
      name: 'print_orders_viewer_fk',
      columns: [table.studioId, table.viewerId],
      foreignColumns: [portalViewers.studioId, portalViewers.id],
    }),
    foreignKey({
      name: 'print_orders_asset_fk',
      columns: [table.studioId, table.assetId],
      foreignColumns: [assets.studioId, assets.id],
    }),
    foreignKey({
      name: 'print_orders_product_fk',
      columns: [table.studioId, table.productId],
      foreignColumns: [printProducts.studioId, printProducts.id],
    }),
    index('print_orders_viewer_idx').on(table.studioId, table.viewerId, table.createdAt),
    index('print_orders_status_idx').on(table.studioId, table.status),
  ],
);

/** An event the lab sent, kept once by its own key, and the moment a job acted on it. */
export const labEvents = pgTable(
  'lab_events',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    lab: text('lab').notNull(),
    /** What makes it the same event when it comes again. */
    eventKey: text('event_key').notNull(),
    type: text('type').notNull(),
    /** The facts read from it: never the client's details. */
    facts: jsonb('facts').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    outcome: text('outcome'),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('lab_events_studio_id_id_key').on(table.studioId, table.id),
    unique('lab_events_once').on(table.studioId, table.lab, table.eventKey),
  ],
);
