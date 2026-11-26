/**
 * An amount of money as a person types it into a price field: "290",
 * "290,50", "1.890,00", "1,890.00". It becomes whole minor units at the edge
 * of the system and is never a decimal after that (non-negotiable 6).
 *
 * What cannot be read as one amount is refused, never rounded or guessed: a
 * price is the one number a studio must not find changed.
 *
 * How many decimals an amount may have depends on the currency: two for the
 * euro, none for the yen, three for the Kuwaiti dinar. The currency is asked,
 * never assumed.
 */
import { minorUnitDigits } from './format.ts';

/** What may stand between groups of three digits: a dot, a comma, a space, an apostrophe. */
const GROUP_MARKS = ['.', ',', ' ', '\u00a0', "'", '\u2019'];
const SHAPE = /^\d(?:[\d.,' \u00a0\u2019]*\d)?$/;

const count = (text: string, mark: string): number => text.split(mark).length - 1;

/** The digits of a whole number written plainly or in groups of three with one mark, or nothing. */
function wholeDigits(text: string): string | undefined {
  if (/^\d+$/.test(text)) return text;
  const marks = GROUP_MARKS.filter((mark) => text.includes(mark));
  const [mark] = marks;
  if (marks.length !== 1 || mark === undefined) return undefined;
  const [first = '', ...groups] = text.split(mark);
  const grouped = /^\d{1,3}$/.test(first) && groups.every((group) => /^\d{3}$/.test(group));
  return grouped ? first + groups.join('') : undefined;
}

/**
 * The amount in minor units of `currency`, or nothing if `typed` is not one
 * amount in it.
 *
 * A dot or a comma may divide the decimals off or group thousands. Which one
 * it does is read from where it stands: the last of two different marks
 * divides the decimals off; a mark that comes more than once groups; and one
 * mark before exactly three digits groups too ("1.890", "1,890"), except in a
 * currency that has three decimals, where "1.234" is the amount itself.
 */
export function parseAmount(typed: string, currency: string): number | undefined {
  // The currency may come from a form like the amount does. One that is not a currency reads as no amount.
  if (!/^[A-Z]{3}$/.test(currency)) return undefined;
  const digits = minorUnitDigits(currency);
  // "290,-" is how a price list in German writes a round amount.
  const text = typed.trim().replace(/,-$/, '');
  if (text.length > 24 || !SHAPE.test(text)) return undefined;

  const dots = count(text, '.');
  const commas = count(text, ',');
  let divider: number | undefined;
  if (dots > 0 && commas > 0) {
    const last = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
    // The mark that divides the decimals off stands once.
    if (count(text, text.charAt(last)) !== 1) return undefined;
    divider = last;
  } else if (dots + commas === 1) {
    const at = Math.max(text.indexOf('.'), text.indexOf(','));
    const groups = /^\d{1,3}$/.test(text.slice(0, at)) && /^\d{3}$/.test(text.slice(at + 1));
    if (!groups || digits === 3) divider = at;
  }

  const whole = wholeDigits(divider === undefined ? text : text.slice(0, divider));
  const decimals = divider === undefined ? '' : text.slice(divider + 1);
  if (whole === undefined) return undefined;
  if (divider !== undefined && (!/^\d+$/.test(decimals) || decimals.length > digits)) {
    return undefined;
  }

  const amount = Number(whole) * 10 ** digits + Number(decimals.padEnd(digits, '0'));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : undefined;
}
