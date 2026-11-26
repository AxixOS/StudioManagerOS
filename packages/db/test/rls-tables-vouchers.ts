/** The voucher tables of the catalogue (ADR 0052): tenant tables whose rows change in named columns only. */
import type { Expected } from './rls-tables.ts';

export const VOUCHER_TABLES: Record<string, Expected> = {
  voucher_products: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: [
      'amounts',
      'deleted_at',
      'description',
      'name',
      'on_sale',
      'position',
      'price_minor',
      'rate_bp',
      'updated_at',
      'validity_months',
    ],
  },
  coupons: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: [
      'active',
      'currency',
      'max_uses',
      'product_ids',
      'updated_at',
      'valid_from',
      'valid_until',
      'value',
    ],
  },
  voucher_orders: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['paid_at', 'status'],
  },
  vouchers: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['gift_sent_at', 'sent_at', 'voided_at'],
  },
};
