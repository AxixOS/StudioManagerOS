/**
 * A quantity as a person types it, read into thousandths: "1", "1,5" and
 * "1.5" hours, "0,25". Never a float: the digits are read as they stand.
 *
 * Pure code.
 */

/** `"1,5"` → `1500`; `undefined` for what is no quantity, zero, or more than three decimals. */
export function parseQuantity(typed: string): number | undefined {
  const match = /^(\d{1,6})(?:[.,](\d{1,3}))?$/.exec(typed.trim());
  if (match === null) return undefined;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(3, '0'));
  const milli = whole * 1000 + fraction;
  return milli > 0 ? milli : undefined;
}

/** `1500` → `"1,5"` in German, `"1.5"` in English: as a person would type it back. */
export function quantityForInput(milli: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 3, useGrouping: false }).format(
    milli / 1000,
  );
}
