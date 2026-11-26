/**
 * Writing an amount of money for a reader. The amount stays in whole minor
 * units until the very last step and is never turned into a floating-point
 * number: the formatter is given the exact decimal as text (non-negotiable 6).
 */

/** How many decimal places a currency has: 2 for EUR, 0 for JPY, 3 for KWD. */
export function minorUnitDigits(currency: string): number {
  return (
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

/** `28900` in EUR → `"289.00"`. Exact, whatever the amount. */
export function minorToDecimal(amountMinor: number, currency: string): string {
  const digits = minorUnitDigits(currency);
  const text = String(Math.trunc(amountMinor)).padStart(digits + 1, '0');
  if (digits === 0) return text;
  return `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

/**
 * `28900` in EUR → `"289 €"` in German, `"€289"` in English. Cents appear only when
 * there are some, as a price reads; with `cents: 'always'`, as an amount on an
 * invoice or a reminder reads: `"289,00 €"`.
 */
export function formatMoney(
  amountMinor: number,
  currency: string,
  locale: string,
  options: { cents?: 'when-any' | 'always' } = {},
): string {
  const digits = minorUnitDigits(currency);
  const round = digits === 0 || (options.cents !== 'always' && amountMinor % 10 ** digits === 0);
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: round ? 0 : digits,
    maximumFractionDigits: round ? 0 : digits,
  });
  // A decimal given as text is formatted exactly, with no detour through a float.
  return formatter.format(minorToDecimal(amountMinor, currency) as Intl.StringNumericLiteral);
}
