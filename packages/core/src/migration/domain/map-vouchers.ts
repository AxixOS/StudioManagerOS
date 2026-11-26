/**
 * The old system's voucher products, coupons and sold vouchers, as the
 * inserts of this one take them (ADR 0062). A sold voucher's code is never
 * kept: only its hash and its last four characters, as for a voucher sold
 * here. Pure code.
 */
import { z } from 'zod';
import { codeHint, hashCode, normalizeCode } from '../../vouchers/domain/code.ts';
import { normalizeCouponCode } from '../../vouchers/domain/price.ts';
import {
  basisPointsOf,
  day,
  decimal,
  instant,
  minorOf,
  oldId,
  parseRow,
  required,
  skip,
  text,
  type MapContext,
  type Mapped,
} from './map-shared.ts';

// ── Products ────────────────────────────────────────────────────────────────

/** `queries.vouchers.insertProduct` without the studio. */
export interface VoucherProductValue {
  kind: 'session';
  name: string;
  description: string | null;
  currency: string;
  priceMinor: number;
  /** Filled by the command: the old system kept no VAT rate on a voucher (`needs.rateBp`). */
  rateBp: null;
  amounts: null;
  validityMonths: number | null;
  onSale: boolean;
  position: number;
  createdAt: Date | undefined;
  updatedAt: Date | undefined;
}

export interface VoucherProductNeeds {
  /** The VAT rate a session voucher is sold at: the studio's, since the old row has none. */
  rateBp: 'studio_rate';
}

const oldProduct = z.object({
  id: oldId,
  name: required,
  description: text,
  detailed_description: text,
  price: decimal,
  validity_period: z.number().int().nullish(),
  is_active: z.boolean().nullish(),
  display_order: z.number().int().nullish(),
  created_at: instant.nullish(),
  updated_at: instant.nullish(),
});

/**
 * Months a voucher is valid. The old column has no unit: what fits a number
 * of months (1 to 60) is months, a larger number is days.
 */
export function validityMonthsOf(period: number | null | undefined): number | null {
  if (period === null || period === undefined || period <= 0) return null;
  const months = period <= 60 ? period : Math.ceil(period / 30.4375);
  return Math.min(months, 360);
}

export function mapVoucherProduct(
  row: Record<string, unknown>,
  context: MapContext,
): Mapped<VoucherProductValue, VoucherProductNeeds> {
  const parsed = parseRow(oldProduct, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  const priceMinor = minorOf(old.price, context.currency);
  if (priceMinor === undefined) return skip('price_invalid');
  if (priceMinor <= 0) return skip('price_not_positive');
  return {
    ok: true,
    value: {
      // Every voucher the old system sold was for a session at a price.
      kind: 'session',
      name: old.name,
      description: old.description ?? old.detailed_description,
      currency: context.currency,
      priceMinor,
      rateBp: null,
      amounts: null,
      validityMonths: validityMonthsOf(old.validity_period),
      onSale: old.is_active ?? false,
      position: Math.max(0, old.display_order ?? 0),
      createdAt: old.created_at ?? undefined,
      updatedAt: old.updated_at ?? undefined,
    },
    needs: { rateBp: 'studio_rate' },
  };
}

// ── Coupons ─────────────────────────────────────────────────────────────────

/** `queries.vouchers.insertCoupon` without the studio and the products' new ids. */
export interface CouponValue {
  code: string;
  kind: 'percent' | 'amount';
  value: number;
  currency: string | null;
  maxUses: number | null;
  validFrom: string | null;
  validUntil: string | null;
  /** Filled by the command from `needs.productOldIds`; `null`: every product. */
  productIds: null;
  active: boolean;
  createdAt: Date | undefined;
  updatedAt: Date | undefined;
}

export interface CouponNeeds {
  /** The old products it was for; `null`: all of them. */
  productOldIds: string[] | null;
}

const oldCoupon = z.object({
  id: oldId,
  code: required,
  discount_type: required,
  discount_value: decimal,
  usage_limit: z.number().int().nullish(),
  start_date: day.nullish(),
  end_date: day.nullish(),
  is_active: z.boolean().nullish(),
  applicable_products: text,
  created_at: instant.nullish(),
  updated_at: instant.nullish(),
});

/** The old column held a JSON list or a comma-separated list of product ids. */
function productList(value: string | null): string[] | null {
  if (value === null) return null;
  let ids: unknown;
  try {
    ids = JSON.parse(value);
  } catch {
    ids = value.split(',');
  }
  const list = (Array.isArray(ids) ? ids : [])
    .map((id) => String(id).trim())
    .filter((id) => id !== '');
  return list.length === 0 ? null : list;
}

export function mapCoupon(
  row: Record<string, unknown>,
  context: MapContext,
): Mapped<CouponValue, CouponNeeds> {
  const parsed = parseRow(oldCoupon, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  const code = normalizeCouponCode(old.code);
  if (!/^[A-Z0-9]{3,32}$/.test(code)) return skip('code_invalid');
  const percent = /^perc/i.test(old.discount_type);
  // A percentage in basis points; an amount in minor units of the studio's currency.
  const value = percent
    ? basisPointsOf(old.discount_value)
    : minorOf(old.discount_value, context.currency);
  if (value === undefined) return skip('value_invalid');
  if (percent ? value < 1 || value > 10_000 : value <= 0) return skip('value_out_of_range');
  return {
    ok: true,
    value: {
      code,
      kind: percent ? 'percent' : 'amount',
      value,
      currency: percent ? null : context.currency,
      maxUses:
        old.usage_limit !== null && old.usage_limit !== undefined && old.usage_limit > 0
          ? old.usage_limit
          : null,
      validFrom: old.start_date ?? null,
      validUntil: old.end_date ?? null,
      productIds: null,
      active: old.is_active ?? true,
      createdAt: old.created_at ?? undefined,
      updatedAt: old.updated_at ?? undefined,
    },
    needs: { productOldIds: productList(old.applicable_products) },
  };
}

// ── Sold vouchers ───────────────────────────────────────────────────────────

/** `queries.vouchers.insertOrder` without the studio, the product's and the coupon's new ids. */
export interface VoucherOrderValue {
  kind: 'session';
  productName: null;
  valueMinor: number;
  priceMinor: number;
  currency: string;
  /** A session voucher's sale is taxed: the command fills these with `saleTax` at the product's rate. */
  rateBp: null;
  netMinor: null;
  taxMinor: null;
  discountMinor: number;
  buyerName: string;
  buyerEmail: string;
  recipientName: string | null;
  recipientEmail: string | null;
  message: string | null;
  sendOn: null;
  locale: 'de' | 'en';
  validityMonths: null;
  status: 'paid' | 'refunded';
  paidAt: Date | null;
  createdAt: Date | undefined;
}

/** `queries.vouchers.issueVoucher` without the studio and the order's new id. */
export interface VoucherValue {
  kind: 'session';
  codeHash: string;
  codeHint: string;
  valueMinor: number;
  currency: string;
  validUntil: string | null;
  /** A refunded voucher is void from its refund; a used one, see `needs.redeemedAt`. */
  voidedAt: Date | null;
  issuedAt: Date | undefined;
}

export interface VoucherSaleNeeds {
  productOldId: string;
  couponOldId: string | null;
  /** The product's name, rate and validity, from the product the command found. */
  fromProduct: 'name_rate_validity';
  /**
   * When the old system marked it used. This system knows a voucher as used
   * only by a payment it made; the command decides what an old use becomes.
   */
  redeemedAt: Date | null;
  /** The voucher to issue for a paid order; none for one that was refunded before it was. */
  voucher: VoucherValue;
}

const oldSale = z.object({
  id: oldId,
  product_id: oldId,
  purchaser_name: required,
  purchaser_email: required,
  recipient_name: text,
  recipient_email: text,
  gift_message: text,
  voucher_code: required,
  original_amount: decimal,
  discount_amount: decimal.nullish(),
  final_amount: decimal,
  currency: text,
  coupon_id: oldId.nullish(),
  payment_status: text,
  is_redeemed: z.boolean().nullish(),
  redeemed_at: instant.nullish(),
  valid_until: day.nullish(),
  created_at: instant.nullish(),
  updated_at: instant.nullish(),
});

export function mapVoucherSale(
  row: Record<string, unknown>,
  context: MapContext,
): Mapped<VoucherOrderValue, VoucherSaleNeeds> {
  const parsed = parseRow(oldSale, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  const status = (old.payment_status ?? '').toLowerCase();
  // An order nobody paid for was never a voucher: it is not brought over.
  if (!['paid', 'completed', 'succeeded', 'refunded'].includes(status)) return skip('not_paid');
  const currency = (old.currency ?? context.currency).toUpperCase();
  const valueMinor = minorOf(old.original_amount, currency);
  const priceMinor = minorOf(old.final_amount, currency);
  const discountMinor = old.discount_amount == null ? 0 : minorOf(old.discount_amount, currency);
  if (valueMinor === undefined || priceMinor === undefined || discountMinor === undefined) {
    return skip('amount_invalid');
  }
  if (valueMinor <= 0 || priceMinor <= 0) return skip('amount_not_positive');
  const code = normalizeCode(old.voucher_code);
  if (code.length < 4) return skip('code_invalid');
  const refunded = status === 'refunded';
  return {
    ok: true,
    value: {
      kind: 'session',
      productName: null,
      valueMinor,
      priceMinor,
      currency,
      rateBp: null,
      netMinor: null,
      taxMinor: null,
      discountMinor: Math.max(0, discountMinor),
      buyerName: old.purchaser_name,
      buyerEmail: old.purchaser_email,
      recipientName: old.recipient_name,
      recipientEmail: old.recipient_email,
      message: old.gift_message,
      sendOn: null,
      locale: context.locale,
      validityMonths: null,
      status: refunded ? 'refunded' : 'paid',
      paidAt: old.created_at ?? null,
      createdAt: old.created_at ?? undefined,
    },
    needs: {
      productOldId: old.product_id,
      couponOldId: old.coupon_id ?? null,
      fromProduct: 'name_rate_validity',
      redeemedAt: old.is_redeemed === true ? (old.redeemed_at ?? old.updated_at ?? null) : null,
      voucher: {
        kind: 'session',
        codeHash: hashCode(code),
        codeHint: codeHint(code),
        valueMinor,
        currency,
        validUntil: old.valid_until ?? null,
        voidedAt: refunded ? (old.updated_at ?? old.created_at ?? null) : null,
        issuedAt: old.created_at ?? undefined,
      },
    },
  };
}
