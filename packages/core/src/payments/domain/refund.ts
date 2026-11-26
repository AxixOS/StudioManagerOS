/**
 * The credit note a refund ends in (ADR 0051). The refund is money back for
 * part or all of a payment, so the credit note takes off the same amount,
 * shared over the invoice's tax rates in proportion to what each rate came to,
 * the cents to the largest remainders. Each rate gets one line, its price
 * stated with VAT, so the credit note adds up to exactly the refund.
 *
 * Pure code.
 */
import {
  computeTotals,
  effectiveRate,
  shareOut,
  type DocumentLine,
  type TaxMode,
} from '../../invoicing/domain/totals.ts';

export interface RefundedInvoice {
  lines: readonly DocumentLine[];
  discountMinor: number;
  pricesIncludeTax: boolean;
  taxMode: TaxMode;
}

/** What a refund is called on its credit note, in the document's language. */
export const REFUND_LINE: Record<'de' | 'en', (day: string) => string> = {
  de: (day) => `Rückerstattung der Zahlung vom ${day}`,
  en: (day) => `Refund of the payment of ${day}`,
};

/** The lines of the credit note for a refund of `refundMinor`, which is at most the invoice's total. */
export function refundLines(
  invoice: RefundedInvoice,
  refundMinor: number,
  description: string,
): DocumentLine[] {
  const totals = computeTotals({
    lines: invoice.lines,
    discountMinor: invoice.discountMinor,
    pricesIncludeTax: invoice.pricesIncludeTax,
    taxMode: invoice.taxMode,
  });
  const shares = shareOut(
    totals.rates.map((rate) => rate.grossMinor),
    refundMinor,
  );
  return totals.rates.flatMap((rate, index) => {
    const share = shares[index] ?? 0;
    // The line's own rate, so the credit note's checklist sees one the studio's country has.
    const line = invoice.lines.find((each) => effectiveRate(each, invoice.taxMode) === rate.rateBp);
    if (share === 0 || line === undefined) return [];
    return [
      {
        description,
        quantityMilli: 1000,
        unitPriceMinor: share,
        rateBp: line.rateBp,
        discountMinor: 0,
      },
    ];
  });
}
