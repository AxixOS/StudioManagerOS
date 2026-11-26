/**
 * What a document's lines add up to (ADR 0008, plan decision 10, answered on
 * 19 Nov 2026: "per rate, once"). Integers in minor units throughout; the one
 * rounding is half-up to the cent, once per rate, on that rate's sum.
 *
 *   1. a line's amount is its quantity times its unit price, less its own discount
 *   2. a discount on the whole document is shared out over the lines in
 *      proportion to their amounts, so it lowers the taxable base, never the tax alone
 *   3. the lines are summed per rate, and the tax of each rate is worked out
 *      once from that sum: from the net when prices exclude VAT, from the gross
 *      when they include it. Both give the same three figures per rate.
 *
 * A small business charges no VAT, and under reverse charge the client owes
 * it: every line then counts at 0 %, and the document carries the note that
 * says why (`notes.ts`).
 *
 * Pure code: no clock, no database.
 */

export const TAX_MODES = ['standard', 'small_business', 'reverse_charge'] as const;
export type TaxMode = (typeof TAX_MODES)[number];

/** One line as a person writes it. */
export interface DocumentLine {
  description: string;
  /** Thousandths: 1000 is one, 1500 is one and a half. */
  quantityMilli: number;
  /** In minor units, with or without VAT as the document says. */
  unitPriceMinor: number;
  /** Basis points: 2000 is 20 %. */
  rateBp: number;
  /** Off this line, in the same terms as the price. */
  discountMinor: number;
}

export interface TotalsInput {
  lines: readonly DocumentLine[];
  /** Off the whole document, in the same terms as the prices. */
  discountMinor: number;
  pricesIncludeTax: boolean;
  taxMode: TaxMode;
}

export interface RateTotal {
  rateBp: number;
  netMinor: number;
  taxMinor: number;
  grossMinor: number;
}

export interface Totals {
  /** Each line's amount after its own discount and its share of the document's, in price terms. */
  lineAmounts: number[];
  /** One entry per rate, highest rate first. */
  rates: RateTotal[];
  netMinor: number;
  taxMinor: number;
  grossMinor: number;
}

/** Why lines cannot be added up: codes, never sentences. */
export class TotalsError extends Error {
  readonly code: TotalsProblem;

  constructor(code: TotalsProblem) {
    super(code);
    this.code = code;
  }
}

export type TotalsProblem = 'line_amount_negative' | 'discount_too_high' | 'amount_too_large';

/** `numerator / denominator` rounded half-up, for whole numbers that are not negative. */
export function divideHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator * 2n + denominator) / (denominator * 2n);
}

const toNumber = (value: bigint): number => {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new TotalsError('amount_too_large');
  return Number(value);
};

/** A line's amount before the document's discount: quantity times price, less its own discount. */
export function lineAmount(line: DocumentLine): number {
  const gross = divideHalfUp(BigInt(line.quantityMilli) * BigInt(line.unitPriceMinor), 1000n);
  const amount = gross - BigInt(line.discountMinor);
  if (amount < 0n) throw new TotalsError('line_amount_negative');
  return toNumber(amount);
}

/**
 * Shares `discount` over `amounts` in proportion to them, to the cent: each
 * line gets its share rounded down, and the cents left over go to the lines
 * with the largest remainders, the earlier line first on a tie.
 */
export function shareOut(amounts: readonly number[], discount: number): number[] {
  const total = amounts.reduce((sum, amount) => sum + BigInt(amount), 0n);
  if (BigInt(discount) > total) throw new TotalsError('discount_too_high');
  if (discount === 0 || total === 0n) return amounts.map(() => 0);
  const exact = amounts.map((amount) => BigInt(amount) * BigInt(discount));
  const shares = exact.map((value) => value / total);
  let left = BigInt(discount) - shares.reduce((sum, share) => sum + share, 0n);
  const order = exact
    .map((value, index) => ({ index, remainder: value % total }))
    .sort((a, b) =>
      a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
    );
  for (const { index } of order) {
    if (left === 0n) break;
    shares[index] = (shares[index] ?? 0n) + 1n;
    left -= 1n;
  }
  return shares.map(toNumber);
}

/** The rate a line counts at: its own, or none where the studio or the client owes no VAT here. */
export const effectiveRate = (line: DocumentLine, mode: TaxMode): number =>
  mode === 'standard' ? line.rateBp : 0;

export function computeTotals(input: TotalsInput): Totals {
  const before = input.lines.map(lineAmount);
  const shares = shareOut(before, input.discountMinor);
  const lineAmounts = before.map((amount, index) => amount - (shares[index] ?? 0));

  const byRate = new Map<number, bigint>();
  input.lines.forEach((line, index) => {
    const rate = effectiveRate(line, input.taxMode);
    byRate.set(rate, (byRate.get(rate) ?? 0n) + BigInt(lineAmounts[index] ?? 0));
  });

  const rates = [...byRate.entries()]
    .sort(([a], [b]) => b - a)
    .map(([rateBp, sum]): RateTotal => {
      const bp = BigInt(rateBp);
      if (input.pricesIncludeTax) {
        const tax = divideHalfUp(sum * bp, 10_000n + bp);
        return {
          rateBp,
          netMinor: toNumber(sum - tax),
          taxMinor: toNumber(tax),
          grossMinor: toNumber(sum),
        };
      }
      const tax = divideHalfUp(sum * bp, 10_000n);
      return {
        rateBp,
        netMinor: toNumber(sum),
        taxMinor: toNumber(tax),
        grossMinor: toNumber(sum + tax),
      };
    });

  return {
    lineAmounts,
    rates,
    netMinor: rates.reduce((sum, rate) => sum + rate.netMinor, 0),
    taxMinor: rates.reduce((sum, rate) => sum + rate.taxMinor, 0),
    grossMinor: rates.reduce((sum, rate) => sum + rate.grossMinor, 0),
  };
}
