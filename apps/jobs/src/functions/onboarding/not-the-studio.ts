/**
 * What stands on a studio's page and is not the studio speaking, and what is
 * not there at all. Found on the first real website this reader met.
 *
 *   - **Clients' reviews.** Their words, usually under their names. A draft
 *     never shows them, so they are taken out before the text is kept or
 *     shown to a model: nothing is gained by holding somebody's name and
 *     opinion, and a name under a heading must never be read as a service.
 *   - **The cookie notice.** The site talking to a visitor's browser. It says
 *     nothing about the studio, and it reads like the studio speaking ("Wir
 *     verwenden …").
 *   - **A part a script fills in.** "Pakete werden geladen…" is all a reader
 *     without scripts gets of a price list that arrives later. The line is
 *     dropped and counted, so the studio can be told why something is missing.
 */
import type * as cheerio from 'cheerio';

type Page = cheerio.CheerioAPI;
type Found = ReturnType<Page>;

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** A heading that announces what clients said. */
const REVIEW_HEADING =
  /kunden sagen|sagen (?:unsere |meine )?kund|kundenstimmen|kundenmeinungen|kundenbewertungen|bewertungen|rezensionen|erfahrungsberichte|erfahrungen (?:unserer|meiner|von)|testimonials?|reviews?|what (?:our |my )?(?:clients|customers|couples|families) (?:say|are saying|said)|kind words/i;
/** A class or an id that names a reviews widget. "preview" is not one. */
const REVIEW_MARK =
  /(?<![a-z])(?:testimonials?|reviews?|bewertung(?:en)?|kundenstimmen?|rezension(?:en)?|trustindex|elfsight)(?![a-z])/i;
/** A class or an id that names a cookie notice. */
const NOTICE_MARK = /(?<![a-z])(?:cookies?|consent|gdpr|dsgvo|cmplz|cookiebot|borlabs)(?![a-z])/i;
const COOKIE = /cookies?/i;
const ASKS_CONSENT = /einwillig|zustimm|akzeptier|ablehn|consent|accept|agree|decline/i;

/** The frame of a page. Nothing here is ever taken out as a whole. */
const FRAME = 'html, body, main, header, footer, nav';
const HEADINGS = 'h1, h2, h3, h4';

const marksOf = (element: Found): string =>
  `${element.attr('id') ?? ''} ${element.attr('class') ?? ''}`;
const textLength = (element: Found): number => tidy(element.text()).length;
const levelOf = (element: Found): number =>
  Number(/^h([1-6])$/i.exec(element.prop('tagName') ?? '')?.[1] ?? 0);

/**
 * Small enough, and not the page itself: safe to take out as one piece. A card
 * of a review may well have a `footer` of its own for the name, so only what
 * every page has once counts as the page: its `main` and its top heading.
 */
const isAPart = (element: Found, maxCharacters: number): boolean =>
  !element.is(FRAME) &&
  element.find('main, h1').length === 0 &&
  textLength(element) <= maxCharacters;

/**
 * Takes the clients' reviews out of the page. Answers how many places it found them in.
 * `keep` sees each piece just before it goes, for a migration that puts them back apart.
 */
function removeReviews(
  $: Page,
  keep?: (piece: Found) => void,
  { pageHeading = false }: { pageHeading?: boolean } = {},
): number {
  let removed = 0;

  $(HEADINGS).each((_, node) => {
    const heading = $(node);
    // Already gone with an earlier one, or not a reviews heading.
    if (heading.closest('html').length === 0) return;
    const words = tidy(heading.text());
    if (words.length > 80 || !REVIEW_HEADING.test(words)) return;
    // On a page about reviews its own top heading is the page, not a part of it.
    if (pageHeading && heading.is('h1')) return;

    // A section of its own: the reviews heading is the first heading in it.
    const section = heading
      .parents()
      .filter((__, parent) => {
        const candidate = $(parent);
        return (
          (candidate.is('section, article, aside') || REVIEW_MARK.test(marksOf(candidate))) &&
          isAPart(candidate, 12_000) &&
          candidate.find(HEADINGS).first().is(heading)
        );
      })
      .first();
    if (section.length > 0) {
      keep?.(section);
      section.remove();
      removed += 1;
      return;
    }
    // No section of its own: the heading, and what follows it up to the next heading of its rank.
    const level = levelOf(heading);
    const isNextPart = (sibling: Found): boolean => {
      // The page's own footer may follow the reviews directly. It is not part of them.
      if (sibling.is(FRAME)) return true;
      const own = levelOf(sibling);
      if (own > 0) return own <= level;
      return sibling.find(HEADINGS).filter((__, inner) => levelOf($(inner)) <= level).length > 0;
    };
    keep?.(heading);
    let next = heading.next();
    while (next.length > 0 && !isNextPart(next)) {
      const after = next.next();
      next.remove();
      next = after;
    }
    heading.remove();
    removed += 1;
  });

  // A widget that says by its name what it is, with or without a heading.
  $('[class], [id]').each((_, node) => {
    const element = $(node);
    if (element.closest('html').length === 0) return;
    if (!REVIEW_MARK.test(marksOf(element)) || !isAPart(element, 12_000)) return;
    if (textLength(element) === 0) return;
    keep?.(element);
    element.remove();
    removed += 1;
  });
  return removed;
}

/** Takes the cookie notice out of the page: by its name, or by what it says. */
function removeNotices($: Page): void {
  $('body *').each((_, node) => {
    const element = $(node);
    // Parents come first, so the outermost piece that is a notice goes, and its parts with it.
    if (element.closest('html').length === 0) return;
    const named = NOTICE_MARK.test(marksOf(element)) && isAPart(element, 3000);
    const words = named ? '' : tidy(element.text());
    const speaks =
      !named &&
      words.length <= 900 &&
      COOKIE.test(words) &&
      ASKS_CONSENT.test(words) &&
      isAPart(element, 900);
    if (named || speaks) element.remove();
  });
}

export interface NotTheStudio {
  /** In how many places clients' reviews were taken out. */
  reviews: number;
}

/** Changes the page it is given: what is not the studio speaking is gone afterwards. */
export function leaveOutWhatIsNotTheStudio(
  $: Page,
  {
    keep,
    pageHeading,
  }: {
    keep?: (piece: Found) => void;
    /** Leave the page's top heading alone, also where it names reviews (a migration keeps the page). */
    pageHeading?: boolean;
  } = {},
): NotTheStudio {
  const reviews = removeReviews($, keep, { pageHeading });
  removeNotices($);
  return { reviews };
}

/** A line that only says something is on its way: "Pakete werden geladen…", "Loading…". */
const ON_ITS_WAY =
  /^(?:[^.!?]{0,40}(?:wird|werden) geladen|l(?:ä|ae)dt|loading|bitte warten|please wait)\s*(?:…|\.{2,})?$/i;

/** The lines without the placeholders, and how many of those there were. */
export function withoutPlaceholders(lines: readonly string[]): {
  lines: string[];
  dropped: number;
} {
  const kept = lines.filter((line) => !(line.length <= 60 && ON_ITS_WAY.test(line.trim())));
  return { lines: kept, dropped: lines.length - kept.length };
}
