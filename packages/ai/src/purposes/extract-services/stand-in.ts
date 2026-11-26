/**
 * What the stand-in answers for `onboarding.extract-services`.
 *
 * It is not a model. It is a handful of fixed rules that read the same text a
 * model would be shown: headings are services, a line with a currency in it
 * that names a service is that service's price. That is enough for tests and
 * for this machine to run the real path with real input, for nothing. Its
 * answers are only as good as its rules, and production never uses it.
 */
import {
  amountsIn,
  flat,
  languageOf,
  type Extraction,
  type ExtractionInput,
} from '@studio/core/onboarding';

/** Headings that organise a page and are not something a studio sells. */
const NOT_A_SERVICE =
  /^(kontakt|contact|preise|prices|pricing|über uns|ueber uns|about|about us|faq|häufige fragen|fragen|impressum|imprint|datenschutz|privacy|portfolio|galerie|gallery|home|start|startseite|leistungen|services|angebot|blog|news|aktuelles|bewertungen|reviews|kundenstimmen)\b/i;

const CURRENCY = [
  { code: 'EUR', marks: ['€', 'eur', 'euro'] },
  { code: 'GBP', marks: ['£', 'gbp'] },
  { code: 'CHF', marks: ['chf', 'sfr'] },
  { code: 'USD', marks: ['$', 'usd'] },
] as const;

const sentencesOf = (text: string): string[] =>
  (text.match(/[^.!?]+[.!?]+/g) ?? []).map((sentence) => sentence.trim());

const withoutMark = (line: string): string => line.replace(/^\s*(?:[-•]|#{1,6})\s+/, '').trim();
const isQuoted = (line: string): boolean => /^\s*>/.test(line);

export function readByRules({ pages }: ExtractionInput): Extraction {
  const [first] = pages;
  const services: Extraction['services'] = [];
  const about: string[] = [];

  for (const page of pages) {
    const lines = page.text.split('\n');
    lines.forEach((line, index) => {
      const heading = /^#{2,3}\s+(.+)$/.exec(line.trim());
      if (
        heading?.[1] !== undefined &&
        !NOT_A_SERVICE.test(heading[1].trim()) &&
        // A heading that is a whole sentence ("Sichern Sie sich ….") is an appeal, not an offer.
        !/[.!?]$/.test(heading[1].trim())
      ) {
        const name = heading[1].trim();
        // What stands between this heading and the next is what the page says about it.
        const said: string[] = [];
        for (const next of lines.slice(index + 1)) {
          if (/^#{1,6}\s/.test(next.trim())) break;
          if (!/^\s*[-•]\s/.test(next) && next.trim() !== '') said.push(next.trim());
        }
        if (!services.some((service) => flat(service.name) === flat(name))) {
          services.push({ name, summary: sentencesOf(said.join(' ')).slice(0, 2), prices: [] });
        }
      }
    });
    if (page === first) {
      for (const sentence of sentencesOf(
        lines.filter((line) => !/^\s*(?:[-•>]|#{1,6})\s/.test(line)).join(' '),
      )) {
        if (/^(wir|unser|we|our)\b/i.test(sentence) && about.length < 3) about.push(sentence);
      }
    }
  }

  // A line that names a currency and a service states a price of that service.
  for (const page of pages) {
    for (const raw of page.text.split('\n')) {
      // What a client says in a quotation is not the studio's price list.
      if (isQuoted(raw)) continue;
      const line = withoutMark(raw);
      const lower = line.toLowerCase();
      const currency = CURRENCY.find(({ marks }) => marks.some((mark) => lower.includes(mark)));
      const amount = amountsIn(line).at(-1);
      if (currency === undefined || amount === undefined || amount.amountMinor < 100) continue;
      const service = services.find((candidate) => flat(line).includes(flat(candidate.name)));
      if (service === undefined) continue;
      service.prices.push({
        label: service.name,
        amountMinor: amount.amountMinor,
        currency: currency.code,
        quote: line,
      });
    }
  }

  const everything = pages.map((page) => page.text).join('\n');
  const title = first?.title ?? '';
  return {
    language: languageOf(pages) ?? 'en',
    studioName: title.split(/\s+[–|-]\s+/)[0]?.trim() || null,
    place: /\bin ([A-ZÄÖÜ][\p{L}-]+)/u.exec(title)?.[1] ?? null,
    about,
    services,
    email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(everything)?.[0] ?? null,
    phone: /\+\d[\d ]{7,}\d/.exec(everything)?.[0] ?? null,
  };
}
