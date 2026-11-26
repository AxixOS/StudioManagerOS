/**
 * The old system's rows as this system's inserts take them (ADR 0062): one
 * mapper per kind of record, in the order the import goes through them, and
 * the old tables and columns each one reads.
 *
 * A mapper parses the old row (it is untrusted), and answers either with the
 * value for the insert, less the studio and what only the command can know
 * (`needs`), or with a code for why the row is not brought over. Nothing is
 * invented: a row that cannot be what it was is skipped, and counted.
 *
 * Pure code: no database, no network.
 */
import { mapAppointment, mapClient, mapLead } from './map-people.ts';
import { mapGallery, mapGalleryImage, mapPost } from './map-content.ts';
import { mapInvoice } from './map-invoices.ts';
import type { MapContext, Mapped } from './map-shared.ts';
import { mapCoupon, mapVoucherProduct, mapVoucherSale } from './map-vouchers.ts';

export * from './map-content.ts';
export * from './map-invoices.ts';
export * from './map-people.ts';
export * from './map-shared.ts';
export * from './map-vouchers.ts';

/** The kinds of record the import brings over, in the order it does: a row names only earlier ones. */
export const KINDS = [
  'clients',
  'leads',
  'voucher-products',
  'coupons',
  'voucher-sales',
  'invoices',
  'appointments',
  'posts',
  'galleries',
  'gallery-images',
] as const;
export type Kind = (typeof KINDS)[number];

export interface OldTable {
  /** The old table a kind is read from. */
  table: string;
  /** The columns read: nothing else is ever asked for. */
  columns: readonly string[];
  /** Rows are read in this order, a page at a time, after the last one read. */
  orderBy: 'id';
  /** Tables read with it, joined by the reader into lists on each row (`items`, `payments`). */
  with?: Readonly<Record<string, { table: string; key: string; columns: readonly string[] }>>;
}

export const OLD_TABLES: Readonly<Record<Kind, OldTable>> = {
  clients: {
    table: 'crm_clients',
    columns: [
      'id',
      'first_name',
      'last_name',
      'email',
      'phone',
      'address',
      'city',
      'state',
      'zip',
      'country',
      'company',
      'vat_number',
      'lead_source',
      'notes',
      'status',
      'created_at',
    ],
    orderBy: 'id',
  },
  leads: {
    table: 'crm_leads',
    columns: [
      'id',
      'name',
      'email',
      'phone',
      'company',
      'message',
      'source',
      'status',
      'created_at',
    ],
    orderBy: 'id',
  },
  'voucher-products': {
    table: 'voucher_products',
    columns: [
      'id',
      'name',
      'description',
      'detailed_description',
      'price',
      'validity_period',
      'is_active',
      'display_order',
      'created_at',
      'updated_at',
    ],
    orderBy: 'id',
  },
  coupons: {
    table: 'discount_coupons',
    columns: [
      'id',
      'code',
      'discount_type',
      'discount_value',
      'usage_limit',
      'start_date',
      'end_date',
      'is_active',
      'applicable_products',
      'created_at',
      'updated_at',
    ],
    orderBy: 'id',
  },
  'voucher-sales': {
    table: 'voucher_sales',
    columns: [
      'id',
      'product_id',
      'purchaser_name',
      'purchaser_email',
      'recipient_name',
      'recipient_email',
      'gift_message',
      'voucher_code',
      'original_amount',
      'discount_amount',
      'final_amount',
      'currency',
      'coupon_id',
      'payment_status',
      'is_redeemed',
      'redeemed_at',
      'valid_until',
      'created_at',
      'updated_at',
    ],
    orderBy: 'id',
  },
  invoices: {
    table: 'crm_invoices',
    columns: [
      'id',
      'invoice_number',
      'client_id',
      'issue_date',
      'due_date',
      'subtotal',
      'tax_amount',
      'discount_amount',
      'total',
      'currency',
      'status',
      'document_type',
      'notes',
      'terms_and_conditions',
      'footer_text',
      'show_company',
      'created_at',
    ],
    orderBy: 'id',
    with: {
      items: {
        table: 'crm_invoice_items',
        key: 'invoice_id',
        columns: ['id', 'description', 'quantity', 'unit_price', 'tax_rate', 'sort_order'],
      },
      payments: {
        table: 'crm_invoice_payments',
        key: 'invoice_id',
        columns: [
          'id',
          'amount',
          'payment_method',
          'payment_reference',
          'payment_date',
          'created_at',
        ],
      },
    },
  },
  appointments: {
    table: 'studio_appointments',
    columns: [
      'id',
      'client_id',
      'title',
      'description',
      'appointment_type',
      'status',
      'start_date_time',
      'end_date_time',
      'location',
      'notes',
      'created_at',
      'updated_at',
    ],
    orderBy: 'id',
  },
  posts: {
    table: 'blog_posts',
    columns: [
      'id',
      'title',
      'slug',
      'content',
      'content_html',
      'excerpt',
      'published',
      'published_at',
      'status',
      'meta_description',
      'seo_title',
      'created_at',
    ],
    orderBy: 'id',
  },
  galleries: {
    table: 'galleries',
    columns: [
      'id',
      'title',
      'client_id',
      'download_enabled',
      'visible_watermark',
      'expires_at',
      'created_at',
      'updated_at',
    ],
    orderBy: 'id',
  },
  'gallery-images': {
    table: 'gallery_images',
    columns: [
      'id',
      'gallery_id',
      'filename',
      'url',
      'title',
      'description',
      'sort_order',
      'size_bytes',
      'content_type',
    ],
    orderBy: 'id',
  },
};

type Mapper = (row: Record<string, unknown>, context: MapContext) => Mapped<unknown, unknown>;

/** One mapper per kind. Each takes the studio's context; those that need none ignore it. */
export const MAPPERS = {
  clients: (row) => mapClient(row),
  leads: (row) => mapLead(row),
  'voucher-products': mapVoucherProduct,
  coupons: mapCoupon,
  'voucher-sales': mapVoucherSale,
  invoices: mapInvoice,
  appointments: (row) => mapAppointment(row),
  posts: mapPost,
  galleries: (row) => mapGallery(row),
  'gallery-images': (row) => mapGalleryImage(row),
} satisfies Record<Kind, Mapper>;
