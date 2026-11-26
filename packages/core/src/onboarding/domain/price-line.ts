/**
 * One line of a page that states a price, read the way a person reads it:
 *
 *   Business-Porträt für Teams   ab   1.890 Euro   pro Team
 *   └ what it is for             └ lowest price    └ what it covers
 *
 * A model points at the line. What the line says is read here, in plain code,
 * so a price cannot lose the words that belong to it: the one above stays a
 * price for teams, and stays a lowest price.
 *
 * A number is a price only where the site writes a currency right next to it,
 * or writes it as money ("290,–"). A number in a sentence about something
 * else, a number somebody says inside quotation marks, and what something is
 * worth or what is taken off ("im Wert von €50", "£20 off") is not one.
 */
import type { PriceCurrency } from './facts.ts';

function toMinor(token: string): number | undefined {
  const compact = token.replace(/[^\d.,]/g, '');
  const last = Math.max(compact.lastIndexOf(','), compact.lastIndexOf('.'));
  if (last === -1) return Number(compact) * 100;
  const whole = compact.slice(0, last).replace(/[.,]/g, '');
  const rest = compact.slice(last + 1);
  if (whole === '' || rest === '') return undefined;
  // "1.890" and "1,890" group thousands; "290,00" and "49.5" carry cents.
  if (rest.length === 3) return Number(whole + rest) * 100;
  if (rest.length <= 2) return Number(whole) * 100 + Number(rest.padEnd(2, '0'));
  return undefined;
}

const NUMBER = /\d{1,3}(?:[ \u00a0'\u2019]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d+)*/g;

/** A number in a piece of text, with where it stands. */
export interface Stated {
  amountMinor: number;
  index: number;
  length: number;
}

/**
 * Every amount a piece of text can be read as stating, in minor units.
 * "1 890" is read both as one number and as its last group, because a site
 * may mean either ("Paket 1 290 €").
 */
export function amountsIn(text: string): Stated[] {
  const found: Stated[] = [];
  for (const match of text.matchAll(NUMBER)) {
    const whole = toMinor(match[0]);
    if (whole !== undefined) {
      found.push({ amountMinor: whole, index: match.index, length: match[0].length });
    }
    const groups = match[0].split(/[ \u00a0'\u2019]/);
    if (groups.length > 1) {
      const last = groups.at(-1) ?? '';
      const alone = toMinor(last);
      if (alone !== undefined) {
        found.push({
          amountMinor: alone,
          index: match.index + match[0].length - last.length,
          length: last.length,
        });
      }
    }
  }
  return found.filter((entry) => Number.isSafeInteger(entry.amountMinor));
}

const CURRENCY_NAMED: Record<PriceCurrency, RegExp> = {
  EUR: /€|(?<!\p{L})(?:eur|euro|euros)(?!\p{L})/iu,
  GBP: /£|(?<!\p{L})(?:gbp|pounds?)(?!\p{L})/iu,
  CHF: /(?<!\p{L})(?:chf|sfr|franken)(?!\p{L})|(?<!\p{L})fr\./iu,
  USD: /\$|(?<!\p{L})(?:usd|dollars?)(?!\p{L})/iu,
};

/** Whether a piece of text names the currency, as a sign or as a word of its own. */
export const namesCurrency = (text: string, currency: PriceCurrency): boolean =>
  CURRENCY_NAMED[currency].test(text);

const MONEY = String.raw`[€£$]|(?<!\p{L})(?:euros?|eur|chf|sfr\.?|fr\.|gbp|usd|pounds?|dollars?|franken)(?!\p{L})`;
/** "290,–" and "290.-": the dash stands where the cents would. */
const DASH = String.raw`[.,]\s?[-–—]+`;
const MONEY_AFTER = new RegExp(String.raw`^(?:${DASH})?\s?(${MONEY})`, 'iu');
const DASH_AFTER = new RegExp(String.raw`^${DASH}`, 'u');
const MONEY_BEFORE = new RegExp(String.raw`(${MONEY})\s?$`, 'iu');
const TRAILS_A_NUMBER = new RegExp(String.raw`\d(?:${DASH})?\s*$`, 'u');
/** "ab 290 €", "from £120", "starting at $90": the site's own way of saying a price is the lowest. */
const FROM = new RegExp(
  String.raw`(?:^|[^\p{L}])(?:ab|from|starting at|starting from)[\s:]*(?:${MONEY})?\s*$`,
  'iu',
);
/** What stands between a name and its price without being part of either. */
const LINKING = new RegExp(
  String.raw`(?:(?<![\p{L}\p{N}])(?:ab|from|starting at|starting from|für|for|nur|only|je|preise?|prices?|kostet|kosten|costs?)|${MONEY})$`,
  'iu',
);
const EDGE = String.raw`\s:;,|·•–—=*~\-`;
const QUOTE_MARKS = /["“”„«»]/gu;
const DIVIDERS = String.raw`,;|·•`;
/**
 * "Gutschein im Wert von €50", "save £20", "bis zu 100 € Rabatt": what something is
 * worth, or what is taken off a price. Neither is what anything costs.
 */
const WORTH_BEFORE =
  /(?<![\p{L}])(?:im wert von|wert von|in h(?:ö|oe)he von|worth|value of|valued at|credit of|voucher for|guthaben (?:von|über)|gutschrift (?:von|über)|gutschein über|rabatt von|ersparnis von|sparen sie|sparst du|spare|sparen|save|bis zu|up to)[\s:]*$/iu;
const WORTH_AFTER =
  /^[\s-]*(?:rabatt|guthaben|gutschein|ersparnis|nachlass|geschenkt|g(?:ü|ue)nstiger|sparen|discount|off|credit|voucher|gift ?card|savings?)(?![\p{L}])/iu;
const MONEY_AT_END = new RegExp(String.raw`(?:${MONEY})\s*$`, 'iu');
const MONEY_AT_START = new RegExp(String.raw`^(?:${DASH})?\s?(?:${MONEY})?`, 'iu');

/** A line as the page wrote it, without its list, heading or quotation mark, with single spaces. */
export const tidyLine = (line: string): string =>
  line
    .normalize('NFKC')
    .replace(/^\s*(?:[-•–>]|#{1,6})\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Whether the reader marked a line as part of a quotation: somebody else's words on the studio's page. */
export const isQuotation = (line: string): boolean => /^\s*>/.test(line);

function nameIn(segment: string): string {
  let rest = segment;
  for (;;) {
    const next = rest.replace(new RegExp(`[${EDGE}]+$`, 'u'), '').replace(LINKING, '');
    if (next === rest) break;
    rest = next;
  }
  return rest
    .replace(new RegExp(String.raw`^(?:${MONEY})`, 'iu'), '')
    .replace(new RegExp(String.raw`^[${EDGE}.)\]]+`, 'u'), '')
    .trim();
}

const noteIn = (segment: string): string =>
  segment
    .replace(new RegExp(String.raw`^(?:${DASH})?\s?(?:${MONEY})?`, 'iu'), '')
    .replace(new RegExp(String.raw`^[${EDGE}.)\]]+`, 'u'), '')
    .replace(new RegExp(String.raw`[${EDGE}(\[]+$`, 'u'), '')
    .trim();

const words = (text: string): number => (text === '' ? 0 : text.split(' ').length);

export interface PriceLine {
  /** What the line itself calls the thing the price is for. Empty if the line is only a price. */
  name: string;
  /** Whether the line's own words say this is the lowest price. */
  from: boolean;
  /** The line's words after the amount: "pro Stunde", "zzgl. MwSt.". Empty if there are none. */
  note: string;
  /** The currency sign or word next to the amount. Empty where the amount is written "290,–". */
  money: string;
}

/**
 * Reads `line` as a statement of the price `amountMinor`, or answers nothing
 * if it is not one: the amount is not there, no currency stands next to it,
 * it stands inside quotation marks, or the line is a sentence about more than
 * a price. `line` is a tidied line (`tidyLine`).
 */
export function readPriceLine(line: string, amountMinor: number): PriceLine | undefined {
  const amounts = amountsIn(line);
  const moneyOf = (entry: Stated): { money: string } | undefined => {
    const after = line.slice(entry.index + entry.length);
    const behind = MONEY_AFTER.exec(after)?.[1];
    if (behind !== undefined) return { money: behind };
    // A sign in front counts unless it trails another number: in "290 € 20 Bilder" it is the 290's.
    const front = MONEY_BEFORE.exec(line.slice(0, entry.index));
    if (front?.[1] !== undefined && !TRAILS_A_NUMBER.test(line.slice(0, front.index))) {
      return { money: front[1] };
    }
    return DASH_AFTER.test(after) ? { money: '' } : undefined;
  };
  const priced = amounts.flatMap((entry) => {
    const money = moneyOf(entry);
    return money === undefined ? [] : [{ ...entry, ...money }];
  });
  const stated = priced.find((entry) => entry.amountMinor === amountMinor);
  if (stated === undefined) return undefined;

  const end = stated.index + stated.length;
  const earlier = priced.filter((entry) => entry.index + entry.length <= stated.index);
  const later = priced.filter((entry) => entry.index >= end);
  const previousEnd = Math.max(0, ...earlier.map((entry) => entry.index + entry.length));
  const nextStart = Math.min(line.length, ...later.map((entry) => entry.index));

  // With another price on the line, the words in between belong to one of the two. A comma,
  // a semicolon or a bar says where one ends and the next begins; without one, nobody can tell.
  let before = line.slice(previousEnd, stated.index);
  if (earlier.length > 0) {
    before = new RegExp(`[${DIVIDERS}]([^${DIVIDERS}]*)$`, 'u').exec(before)?.[1] ?? before;
  }
  let after = line.slice(end, nextStart);
  if (later.length > 0) {
    after = new RegExp(`^([^${DIVIDERS}]*)[${DIVIDERS}]`, 'u').exec(after)?.[1] ?? '';
  }

  // An odd number of quotation marks before the amount: it stands inside what somebody said.
  if ((line.slice(0, stated.index).match(QUOTE_MARKS) ?? []).length % 2 === 1) return undefined;

  // A value or a discount, said by the words right around the amount.
  if (
    WORTH_BEFORE.test(before.replace(MONEY_AT_END, '')) ||
    WORTH_AFTER.test(after.replace(MONEY_AT_START, ''))
  ) {
    return undefined;
  }

  const name = nameIn(before);
  const note = noteIn(after);
  // A price line is short: a name, a price, perhaps a few words about it. A sentence that
  // goes on is about something else, and what its number means is not for this code to guess.
  if (name.length > 70 || words(name) > 8 || note.length > 60 || words(note) > 6) return undefined;
  return { name, from: FROM.test(before), note, money: stated.money };
}
