import { describe, expect, it } from 'vitest';
import {
  computeTotals,
  divideHalfUp,
  lineAmount,
  shareOut,
  TotalsError,
  type DocumentLine,
  type TotalsInput,
} from './totals.ts';

const line = (
  unitPriceMinor: number,
  rateBp = 2000,
  more: Partial<DocumentLine> = {},
): DocumentLine => ({
  description: 'Portrait session',
  quantityMilli: 1000,
  unitPriceMinor,
  rateBp,
  discountMinor: 0,
  ...more,
});

const totals = (lines: DocumentLine[], more: Partial<TotalsInput> = {}) =>
  computeTotals({ lines, discountMinor: 0, pricesIncludeTax: false, taxMode: 'standard', ...more });

const codeOf = (run: () => unknown): string | undefined => {
  try {
    run();
  } catch (error) {
    if (error instanceof TotalsError) return error.code;
    throw error;
  }
  return undefined;
};

describe('rounding', () => {
  it('rounds half up, once', () => {
    expect(divideHalfUp(5n, 2n)).toBe(3n);
    expect(divideHalfUp(4n, 2n)).toBe(2n);
    expect(divideHalfUp(149n, 100n)).toBe(1n);
    expect(divideHalfUp(150n, 100n)).toBe(2n);
    expect(divideHalfUp(0n, 7n)).toBe(0n);
  });

  it('works out the tax of a rate on its sum, not line by line', () => {
    // Three lines of 0.03 at 20 %: 0.09 has a tax of 0.018, so 0.02, once.
    // Rounded line by line it would be 0.01 three times, 0.03.
    const pennies = totals([line(3), line(3), line(3)]);
    expect(pennies.rates).toEqual([{ rateBp: 2000, netMinor: 9, taxMinor: 2, grossMinor: 11 }]);
  });
});

describe('a line', () => {
  it('is its quantity times its price, less its own discount', () => {
    expect(lineAmount(line(18_000))).toBe(18_000);
    expect(lineAmount(line(4_000, 2000, { quantityMilli: 1500 }))).toBe(6_000);
    // 0.333 × 1.00 is 0.333, so 0.33.
    expect(lineAmount(line(100, 2000, { quantityMilli: 333 }))).toBe(33);
    expect(lineAmount(line(100, 2000, { quantityMilli: 335 }))).toBe(34);
    expect(lineAmount(line(18_000, 2000, { discountMinor: 3_000 }))).toBe(15_000);
  });

  it('may cost nothing, but never less', () => {
    expect(lineAmount(line(0))).toBe(0);
    expect(codeOf(() => lineAmount(line(1_000, 2000, { discountMinor: 1_001 })))).toBe(
      'line_amount_negative',
    );
  });
});

describe('a discount on the whole document', () => {
  it('is shared out in proportion, to the cent, and the shares add up', () => {
    expect(shareOut([10_000, 5_000], 3_000)).toEqual([2_000, 1_000]);
    // 100 over three equal lines: 33, 33, 34 would be unfair to the last; the earliest gets the cent.
    expect(shareOut([1_000, 1_000, 1_000], 100)).toEqual([34, 33, 33]);
    for (const [amounts, discount] of [
      [[333, 667], 101],
      [[1, 1, 1, 1, 1, 1, 1], 5],
      [[99_999, 1, 50_000], 12_345],
    ] as const) {
      const shares = shareOut(amounts, discount);
      expect(shares.reduce((sum, share) => sum + share, 0)).toBe(discount);
      shares.forEach((share, index) => {
        expect(share).toBeLessThanOrEqual(amounts[index] ?? 0);
      });
    }
  });

  it('lowers the base the tax is worked out on', () => {
    // 100 + 50 at 20 %, less 30: the base is 120, the tax 24 (not 30 less nothing).
    const result = totals([line(10_000), line(5_000)], { discountMinor: 3_000 });
    expect(result.lineAmounts).toEqual([8_000, 4_000]);
    expect(result.rates).toEqual([
      { rateBp: 2000, netMinor: 12_000, taxMinor: 2_400, grossMinor: 14_400 },
    ]);
  });

  it('is shared over the rates too', () => {
    // 100 at 20 % and 100 at 13 %, less 20: each rate's base is 90.
    const result = totals([line(10_000, 2000), line(10_000, 1300)], { discountMinor: 2_000 });
    expect(result.rates).toEqual([
      { rateBp: 2000, netMinor: 9_000, taxMinor: 1_800, grossMinor: 10_800 },
      { rateBp: 1300, netMinor: 9_000, taxMinor: 1_170, grossMinor: 10_170 },
    ]);
    expect(result.grossMinor).toBe(20_970);
  });

  it('can be the whole amount, and no more', () => {
    expect(totals([line(5_000)], { discountMinor: 5_000 }).grossMinor).toBe(0);
    expect(codeOf(() => totals([line(5_000)], { discountMinor: 5_001 }))).toBe('discount_too_high');
  });
});

describe('the breakdown per rate', () => {
  it('shows net, rate and tax for every rate, highest first', () => {
    const result = totals([line(1_000, 1000), line(2_000, 2000), line(500, 1300), line(700, 2000)]);
    expect(result.rates.map((rate) => rate.rateBp)).toEqual([2000, 1300, 1000]);
    expect(result.rates[0]).toEqual({
      rateBp: 2000,
      netMinor: 2_700,
      taxMinor: 540,
      grossMinor: 3_240,
    });
    expect(result.netMinor).toBe(4_200);
    expect(result.taxMinor).toBe(540 + 65 + 100);
    expect(result.grossMinor).toBe(result.netMinor + result.taxMinor);
  });

  it('gives the same figures from prices that include VAT', () => {
    // 180.00 including 20 % is 150.00 net and 30.00 tax.
    const result = totals([line(18_000)], { pricesIncludeTax: true });
    expect(result.rates).toEqual([
      { rateBp: 2000, netMinor: 15_000, taxMinor: 3_000, grossMinor: 18_000 },
    ]);
    // 0.10 including 20 % is 0.0833 net: the tax is 0.0167, so 0.02, once, on the sum.
    const small = totals([line(5), line(5)], { pricesIncludeTax: true });
    expect(small.rates).toEqual([{ rateBp: 2000, netMinor: 8, taxMinor: 2, grossMinor: 10 }]);
  });

  it('always adds up: net and tax make the gross, the rates make the whole', () => {
    const prices = [1, 7, 99, 333, 1_999, 18_000, 123_457];
    for (const pricesIncludeTax of [false, true]) {
      for (const rate of [2000, 1300, 1000, 0]) {
        const result = totals(
          prices.map((price, index) => line(price, index % 2 === 0 ? rate : 2000)),
          { pricesIncludeTax, discountMinor: 777 },
        );
        for (const each of result.rates) {
          expect(each.netMinor + each.taxMinor).toBe(each.grossMinor);
        }
        expect(result.netMinor + result.taxMinor).toBe(result.grossMinor);
      }
    }
  });
});

describe('where no VAT is charged', () => {
  it('a small business counts every line at 0 %', () => {
    const result = totals([line(18_000, 2000), line(5_000, 1300)], { taxMode: 'small_business' });
    expect(result.rates).toEqual([
      { rateBp: 0, netMinor: 23_000, taxMinor: 0, grossMinor: 23_000 },
    ]);
  });

  it('under reverse charge the client owes it, so the invoice shows none', () => {
    const result = totals([line(18_000)], { taxMode: 'reverse_charge', pricesIncludeTax: false });
    expect(result.taxMinor).toBe(0);
    expect(result.grossMinor).toBe(18_000);
  });
});

describe('very large amounts', () => {
  it('are refused rather than rounded wrongly', () => {
    expect(
      codeOf(() =>
        totals([line(Number.MAX_SAFE_INTEGER, 2000), line(Number.MAX_SAFE_INTEGER, 2000)]),
      ),
    ).toBe('amount_too_large');
  });
});
