import { describe, expect, it } from 'vitest';
import { codeHint, hashCode, looksLikeCode, normalizeCode, voucherCodeFor } from './code.ts';
import { couponProblem, saleTax, validUntil, voucherPrice, type CouponTerms } from './price.ts';

const SECRET = 'only-for-these-tests-0123456789abcdef';
const ORDER = '01890000-0000-7000-8000-00000000000a';

describe('a voucher code', () => {
  it('is the same for a retried email, different for another order, and reads without look-alikes', () => {
    const code = voucherCodeFor(SECRET, ORDER);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(voucherCodeFor(SECRET, ORDER)).toBe(code);
    expect(voucherCodeFor(SECRET, '01890000-0000-7000-8000-00000000000b')).not.toBe(code);
    expect(voucherCodeFor('another secret', ORDER)).not.toBe(code);
  });

  it('is found however it is typed, and only its hash and last four are kept', () => {
    const code = voucherCodeFor(SECRET, ORDER);
    const typed = ` ${code.toLowerCase().replaceAll('-', ' ')} `;
    expect(normalizeCode(typed)).toBe(code.replaceAll('-', ''));
    expect(hashCode(typed)).toBe(hashCode(code));
    expect(hashCode(code)).not.toContain(code.replaceAll('-', ''));
    expect(codeHint(code)).toBe(code.slice(-4));
    expect(looksLikeCode(typed)).toBe(true);
    // Too short to be any code: not even looked up.
    expect(looksLikeCode('AB-12')).toBe(false);
  });

  it('also looks up a code the old system printed (ADR 0062), by its hash', () => {
    expect(looksLikeCode('alt-code-0001')).toBe(true);
    expect(hashCode('alt-code-0001')).toBe(hashCode('ALTCODE0001'));
    expect(looksLikeCode('X'.repeat(33))).toBe(false);
  });
});

const coupon: CouponTerms = {
  kind: 'percent',
  value: 1_000,
  currency: null,
  active: true,
  maxUses: 2,
  validFrom: '2026-11-01',
  validUntil: '2026-12-24',
  productIds: null,
};
const order = { productId: 'p1', currency: 'EUR', today: '2026-11-20', uses: 0 };

describe('a coupon', () => {
  it('is refused when it is off, early, late, used up, for another product or another currency', () => {
    expect(couponProblem(coupon, order)).toBeNull();
    expect(couponProblem({ ...coupon, active: false }, order)).toBe('coupon_inactive');
    expect(couponProblem(coupon, { ...order, today: '2026-10-31' })).toBe('coupon_not_yet');
    expect(couponProblem(coupon, { ...order, today: '2026-12-25' })).toBe('coupon_expired');
    expect(couponProblem(coupon, { ...order, uses: 2 })).toBe('coupon_used_up');
    expect(couponProblem({ ...coupon, productIds: ['p2'] }, order)).toBe('coupon_not_for_product');
    expect(couponProblem({ ...coupon, kind: 'amount', value: 500, currency: 'GBP' }, order)).toBe(
      'coupon_currency',
    );
  });

  it('takes its share off, rounded half-up, never below what Stripe takes', () => {
    expect(voucherPrice(24_000, null, 50)).toEqual({ priceMinor: 24_000, discountMinor: 0 });
    expect(voucherPrice(24_005, { kind: 'percent', value: 1_000 }, 50)).toEqual({
      priceMinor: 21_604,
      discountMinor: 2_401,
    });
    expect(voucherPrice(5_000, { kind: 'amount', value: 6_000 }, 50)).toEqual({
      priceMinor: 50,
      discountMinor: 4_950,
    });
  });
});

describe('a session voucher’s sale and its validity', () => {
  it('splits the price into net and tax at its rate', () => {
    expect(saleTax(24_000, 2_000)).toEqual({ netMinor: 20_000, taxMinor: 4_000 });
    expect(saleTax(10_000, 1_000)).toEqual({ netMinor: 9_091, taxMinor: 909 });
  });

  it('lasts as many months as the studio chose, or has no end date', () => {
    expect(validUntil('2026-11-20', null)).toBeNull();
    expect(validUntil('2026-11-20', 36)).toBe('2029-11-20');
    expect(validUntil('2027-01-31', 1)).toBe('2027-02-28');
  });
});
