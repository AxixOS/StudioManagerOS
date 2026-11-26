/**
 * The guard between a model and a studio's draft (non-negotiable 8: never
 * invent facts or prices).
 *
 * A model is asked to copy from the studio's pages. This holds every item of
 * its answer against those pages, with plain string comparison and arithmetic:
 *
 *   - a name, a sentence, a place or an address stays only if the pages say it
 *   - a price stays only if a line of a page states exactly that amount with
 *     its currency next to it. The model points at the line; what the price
 *     is for, whether it is a lowest price and what it covers are then read
 *     from that line itself (`price-line.ts`), not taken from the model
 *   - what a client says in a quotation is never the studio's price, and never
 *     the studio's own sentence or the name of something it offers
 *
 * What does not pass is left out and counted, so the studio can be told.
 * Nothing here can add anything: the worst a model can do is lose a fact.
 */
import {
  SITE_LANGUAGES,
  type Extraction,
  type LeftOut,
  type OfferedService,
  type ReadPage,
  type SiteFacts,
  type SiteLanguage,
  type StatedPrice,
} from './facts.ts';
import { isQuotation, namesCurrency, readPriceLine, tidyLine } from './price-line.ts';

/** Text as it is compared: capitals, spacing, list and heading marks and typographic variants do not count. */
export function flat(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/^\s*(?:[-•–>]|#{1,6})\s+/gm, '')
    .toLowerCase()
    .replace(/[‘’‚′`]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/[*_>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const clip = (text: string, max: number): string => {
  const tidy = text.replace(/\s+/g, ' ').trim();
  return tidy.length <= max ? tidy : `${tidy.slice(0, max - 1).trimEnd()}…`;
};

const STOP_WORDS: Record<SiteLanguage, readonly string[]> = {
  de: ['und', 'der', 'die', 'das', 'für', 'mit', 'wir', 'ist', 'nicht', 'ein', 'eine', 'auf'],
  en: ['and', 'the', 'for', 'with', 'we', 'is', 'not', 'a', 'of', 'to', 'your', 'our'],
};

/** The language most of the words are in, or nothing when it is too close to call. */
export function languageOf(pages: readonly ReadPage[]): SiteLanguage | undefined {
  const words = flat(pages.map((page) => page.text).join(' ')).split(/[^\p{L}]+/u);
  const count = (language: SiteLanguage): number =>
    words.filter((word) => STOP_WORDS[language].includes(word)).length;
  const [de, en] = [count('de'), count('en')];
  if (de >= 5 && de > en * 2) return 'de';
  if (en >= 5 && en > de * 2) return 'en';
  return undefined;
}

/** One line of a page, as it is compared and as it is read. */
interface Line {
  /** Marked by the reader as part of a quotation. */
  quoted: boolean;
  heading: boolean;
  tidy: string;
  flat: string;
}

/** A page as the guard reads it: all of it as one text to search, and line by line. */
interface Sheet {
  text: string;
  lines: Line[];
}

const sheetOf = (page: ReadPage): Sheet => ({
  text: flat(`${page.title}\n${page.text}`),
  lines: [`# ${page.title}`, ...page.text.split('\n')]
    .map((raw) => ({
      quoted: isQuotation(raw),
      heading: /^\s*#{1,6}\s/.test(raw),
      tidy: tidyLine(raw),
      flat: flat(raw),
    }))
    .filter((line) => line.flat !== ''),
});

/**
 * What a line that is only a price is the price of: the model's name for it,
 * if that name is the heading the price stands under, or stands close to the
 * price as a line of its own (a table cell, a card's title).
 */
function nameNear(sheet: Sheet, at: number, label: string): string | undefined {
  const wanted = flat(label);
  if (wanted.length < 2) return undefined;
  // Upwards as far as the heading the price stands under, and never past it: what is
  // above that heading belongs to something else. A plain line counts only close by.
  for (let above = at - 1; above >= 0 && at - above <= 12; above--) {
    const line = sheet.lines[above];
    if (line === undefined) break;
    if (line.flat === wanted && (line.heading || at - above <= 4)) return label;
    if (line.heading) break;
  }
  // Downwards a line or two: a card may state its price first and its name after.
  for (let below = at + 1; below <= at + 2; below++) {
    const line = sheet.lines[below];
    if (line === undefined) break;
    if (line.flat === wanted) return label;
    if (line.heading) break;
  }
  return undefined;
}

/** Whether `needle` stands in `line` at least once with an even number of quotation marks before it. */
function outsideQuotationMarks(line: string, needle: string): boolean {
  for (let at = line.indexOf(needle); at !== -1; at = line.indexOf(needle, at + 1)) {
    if ((line.slice(0, at).match(/["«»]/g) ?? []).length % 2 === 0) return true;
  }
  return false;
}

export interface Confirmed {
  facts: SiteFacts;
  leftOut: LeftOut;
}

/** Holds a model's answer against the pages it was shown. See the head of this file. */
export function confirm(extraction: Extraction, pages: readonly ReadPage[]): Confirmed {
  const sheets = pages.map(sheetOf);
  const site = sheets.map((sheet) => sheet.text).join('\n');
  const says = (words: string): boolean => {
    const needle = flat(words);
    return needle.length >= 2 && site.includes(needle);
  };
  // What the studio itself says: on a line that is not a quotation, and not inside
  // quotation marks. A client's sentence about the studio is on the page too, and it
  // must not come back as the studio's own words or as the name of a service.
  const ownText = sheets
    .map((sheet) =>
      sheet.lines
        .filter((line) => !line.quoted)
        .map((line) => line.flat)
        .join(' '),
    )
    .join('\n');
  const saysItself = (words: string): boolean => {
    const needle = flat(words);
    if (needle.length < 2 || /^["«]/.test(needle) || !ownText.includes(needle)) return false;
    const lines = sheets
      .flatMap((sheet) => sheet.lines)
      .filter((line) => !line.quoted && line.flat.includes(needle));
    // Running over several lines, it is not inside one line's quotation marks.
    return lines.length === 0 || lines.some((line) => outsideQuotationMarks(line.flat, needle));
  };
  const leftOut: LeftOut = { services: 0, prices: 0, details: 0 };
  const detail = (value: string | null, max: number): string | null => {
    if (value === null || value.trim() === '') return null;
    if (says(value)) return clip(value, max);
    leftOut.details += 1;
    return null;
  };

  const price = (
    claimed: Extraction['services'][number]['prices'][number],
  ): StatedPrice | undefined => {
    const quote = flat(claimed.quote);
    if (quote.length < 2 || claimed.amountMinor < 1) return undefined;
    const read = new Map<string, StatedPrice>();
    for (const sheet of sheets) {
      if (!sheet.text.includes(quote)) continue;
      sheet.lines.forEach((line, at) => {
        // The quote points at a line: it is part of the line, or the line is part of it.
        if (line.quoted || (!line.flat.includes(quote) && !quote.includes(line.flat))) return;
        const stated = readPriceLine(line.tidy, claimed.amountMinor);
        if (stated === undefined) return;
        // The currency stands next to the amount. Written "290,–", the page must name it somewhere.
        const named =
          stated.money === ''
            ? namesCurrency(sheet.text, claimed.currency)
            : namesCurrency(stated.money, claimed.currency);
        if (!named) return;
        const name = stated.name === '' ? nameNear(sheet, at, claimed.label.trim()) : stated.name;
        if (name === undefined) return;
        const found: StatedPrice = {
          label: clip(name, 120),
          kind: stated.from ? 'from' : 'fixed',
          amountMinor: claimed.amountMinor,
          currency: claimed.currency,
          note: stated.note === '' ? null : clip(stated.note, 160),
        };
        read.set(`${flat(found.label)}|${found.kind}|${flat(found.note ?? '')}`, found);
      });
    }
    // Several lines hold the quote and say different things: the one that names what the
    // model named is meant. If that does not settle it, nobody can say which price this is.
    const all = [...read.values()];
    if (all.length <= 1) return all[0];
    const meant = all.filter((found) => flat(found.label) === flat(claimed.label));
    return meant.length === 1 ? meant[0] : undefined;
  };

  // A service the model names twice is one service: the second mention goes
  // through the same checks and adds what it has to the first.
  const byName = new Map<string, { name: string; sentences: string[]; prices: StatedPrice[] }>();
  for (const claimed of extraction.services) {
    const name = claimed.name.trim();
    if (name.length < 2 || name.length > 120 || !saysItself(name)) {
      leftOut.services += 1;
      leftOut.prices += claimed.prices.length;
      continue;
    }
    const known = byName.get(flat(name)) ?? { name: clip(name, 120), sentences: [], prices: [] };
    byName.set(flat(name), known);

    for (const sentence of claimed.summary) {
      if (
        saysItself(sentence) &&
        !known.sentences.some((other) => flat(other) === flat(sentence))
      ) {
        known.sentences.push(sentence);
      }
    }
    for (const entry of claimed.prices) {
      const confirmed = price(entry);
      if (confirmed === undefined) leftOut.prices += 1;
      else if (
        !known.prices.some(
          (other) =>
            other.amountMinor === confirmed.amountMinor &&
            flat(other.label) === flat(confirmed.label),
        )
      ) {
        known.prices.push(confirmed);
      }
    }
  }
  const services: OfferedService[] = [...byName.values()].map((service) => ({
    name: service.name,
    summary: clip(service.sentences.slice(0, 2).join(' '), 400),
    prices: service.prices.slice(0, 12),
  }));

  const email = extraction.email?.trim().toLowerCase() ?? null;
  const phone = extraction.phone?.trim() ?? null;
  const phoneDigits = phone?.replace(/\D/g, '') ?? '';
  const phoneIsThere =
    phoneDigits.length >= 6 &&
    pages.some((page) =>
      page.text.split('\n').some((line) => line.replace(/\D/g, '').includes(phoneDigits)),
    );
  if (phone !== null && phone !== '' && !phoneIsThere) leftOut.details += 1;

  return {
    facts: {
      // The pages themselves say which language they are in. The model's word decides only a tie.
      language:
        languageOf(pages) ??
        (SITE_LANGUAGES.includes(extraction.language) ? extraction.language : 'en'),
      studioName: detail(extraction.studioName, 120),
      place: detail(extraction.place, 120),
      about: extraction.about
        .filter((sentence) => sentence.trim() !== '' && saysItself(sentence))
        .slice(0, 3)
        .map((sentence) => clip(sentence, 400)),
      services: services.slice(0, 12),
      email:
        email !== null && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200
          ? detail(email, 200)
          : null,
      phone: phoneIsThere && phone !== null ? clip(phone, 40) : null,
    },
    leftOut,
  };
}
