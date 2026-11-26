/** The print shop's tables of the catalogue (ADR 0055): tenant tables whose rows change in named columns only. */
import type { Expected } from './rls-tables.ts';

export const PRINT_TABLES: Record<string, Expected> = {
  lab_accounts: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: [
      'catalogue_read_at',
      'connected_at',
      'connected_by',
      'failure',
      'sealed_key',
      'sealed_signing_secret',
      'status',
      'subscription_id',
      'updated_at',
    ],
    openings: ['lab_webhook_lookup'],
  },
  print_catalogue: { kind: 'tenant', grants: ['DELETE', 'INSERT', 'SELECT'] },
  print_products: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: [
      'deleted_at',
      'lab_price_at',
      'lab_price_minor',
      'name',
      'on_sale',
      'position',
      'price_minor',
      'updated_at',
    ],
  },
  print_settings: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['return_address', 'shipping_minor', 'tax_bp', 'updated_at'],
  },
  print_orders: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: [
      'carrier',
      'failure',
      'lab_build_id',
      'lab_order_id',
      'paid_at',
      'placed_at',
      'shipped_at',
      'status',
      'submission_id',
      'tracking_number',
      'tracking_url',
      'updated_at',
    ],
    openings: ['print_sweeper_sees_open'],
  },
  lab_events: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['outcome', 'processed_at'],
  },
};
