/**
 * What a voucher costs and what it is taxed with (ADR 0052): the value, less
 * a coupon, checked on the server, never less than the smallest amount Stripe
 * takes. A session voucher's sale is taxed at its rate (single-purpose); a
 * value voucher's is not (multi-purpose).
 *
 * Pure code.
 */
import { divideHalfUp } from '../../invoicing/domain/totals.ts';

export interface CouponTerms {
  kind: 'percent' | 'amount';
  /** Basis points, or minor units. */
  value: number;
  currency: string | null;
  active: boolean;
  maxUses: number | null;
  validFrom: string | null;
  validUntil: string | null;
  productIds: readonly string[] | null;
}

/** Why a coupon cannot be used on an order: a code, translated by the screen. */
export type CouponProblem =
  | 'coupon_inactive'
  | 'coupon_not_yet'
  | 'coupon_expired'
  | 'coupon_used_up'
  | 'coupon_not_for_product'
  | 'coupon_currency';

export function couponProblem(
  coupon: CouponTerms,
  order: { productId: string; currency: string; today: string; uses: number },
): CouponProblem | null {
  if (!coupon.active) return 'coupon_inactive';
  if (coupon.validFrom !== null && order.today < coupon.validFrom) return 'coupon_not_yet';
  if (coupon.validUntil !== null && order.today > coupon.validUntil) return 'coupon_expired';
  if (coupon.maxUses !== null && order.uses >= coupon.maxUses) return 'coupon_used_up';
  if (coupon.productIds !== null && !coupon.productIds.includes(order.productId)) {
    return 'coupon_not_for_product';
  }
  if (coupon.kind === 'amount' && coupon.currency !== order.currency) return 'coupon_currency';
  return null;
}

/** A coupon's code in the one spelling it is kept in: upper case, letters and digits. */
export const normalizeCouponCode = (typed: string): string =>
  typed.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The price of a voucher of `valueMinor` with a coupon, never below `minimumMinor`. */
export function voucherPrice(
  valueMinor: number,
  coupon: Pick<CouponTerms, 'kind' | 'value'> | null,
  minimumMinor: number,
): { priceMinor: number; discountMinor: number } {
  if (coupon === null) return { priceMinor: valueMinor, discountMinor: 0 };
  const off =
    coupon.kind === 'percent'
      ? Number(divideHalfUp(BigInt(valueMinor) * BigInt(coupon.value), 10_000n))
      : coupon.value;
  const priceMinor = Math.max(minimumMinor, valueMinor - Math.min(off, valueMinor));
  return { priceMinor, discountMinor: valueMinor - priceMinor };
}

/** The net and the tax in a gross amount at `rateBp`, the tax rounded half-up. */
export function saleTax(
  grossMinor: number,
  rateBp: number,
): { netMinor: number; taxMinor: number } {
  const netMinor = Number(divideHalfUp(BigInt(grossMinor) * 10_000n, BigInt(10_000 + rateBp)));
  return { netMinor, taxMinor: grossMinor - netMinor };
}

/** The last day a voucher bought on `day` can be used, or `null` for no end date. */
export function validUntil(day: string, months: number | null): string | null {
  if (months === null) return null;
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastOfMonth = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date, lastOfMonth));
  return target.toISOString().slice(0, 10);
}
