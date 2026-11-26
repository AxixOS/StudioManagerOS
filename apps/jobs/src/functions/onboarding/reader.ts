/**
 * The website reader: goes to the address a studio gave, reads a handful of
 * its pages and comes back with their text, or with the exact reason it could
 * not (kickoff: "quota or failure states say exactly what happened").
 *
 * It behaves as a polite stranger:
 *   - it says who it is, and never pretends to be a browser
 *   - it asks robots.txt first, and stays out of what the site closes to robots.
 *     The old system read robots.txt only to find sitemaps.
 *   - it stays on the one site, reads at most ten pages, and stops after a minute
 *   - it runs no scripts. A site that only exists once a browser has run its
 *     scripts is refused, with that reason.
 *
 * Every request goes through the guarded fetcher, so an address that leads to
 * a private network is refused before anything is sent.
 */
import { READER, type ReadPage, type Refusal } from '@studio/core/onboarding';
import robotsParserModule from 'robots-parser';
import { OutboundError, type Fetcher } from '../../outbound/fetcher.ts';
import { readHtml, type PictureCandidate } from './html.ts';

/** What `robots-parser` gives back, as far as it is used here. */
interface Robots {
  isAllowed(url: string, userAgent?: string): boolean | undefined;
}
// The library is a CommonJS module whose types describe its default export in a
// way this project's module settings do not read as callable. It is this function.
const robotsParser = robotsParserModule as unknown as (url: string, contents: string) => Robots;

export type ReadSite =
  | {
      outcome: 'read';
      pages: ReadPage[];
      /** Pages the site asks robots not to read, or that could not be fetched. */
      skipped: number;
      /** Pages on which a script fills in a part that this reader therefore did not get. */
      scripted: number;
      /** Pages on which clients' reviews were left out. */
      reviews: number;
      pictures: PictureCandidate[];
      colours: string[];
    }
  | { outcome: 'refused'; reason: Refusal };

export interface ReaderOptions {
  /** The name the reader goes by in robots.txt: the first word of its user agent. */
  robotsName: string;
  /** The clock, in milliseconds. For tests. */
  now?: () => number;
}

const PAGE_BYTES = 2_000_000;
const PAGE_MS = 12_000;
const TOTAL_MS = 60_000;
const MAX_DEPTH = 2;
const MAX_PICTURES = 40;

/** Where a studio says what it does and what it costs. Read first, while there is time. */
const WORTH_READING =
  /preis|price|pricing|leistung|angebot|service|shooting|session|paket|package|about|ueber|über|studio|kontakt|contact/i;
/** Not pages about the studio: shops, logins, archives, files. */
const NOT_WORTH_READING =
  /login|logout|signin|warenkorb|cart|checkout|wp-admin|wp-login|wp-json|feed|\/tag\/|\/category\/|\/author\/|search|impressum|datenschutz|privacy|agb|terms|\.(pdf|jpe?g|png|webp|gif|svg|zip|mp4|mp3|xml|json|css|js)$/i;
/** A page that is a bot check and not the site. */
const BOT_CHECK =
  /just a moment|checking your browser|attention required|verify you are human|captcha/i;

const sameSite = (a: string, b: string): boolean =>
  a.replace(/^www\./, '') === b.replace(/^www\./, '');

/** One address per page: no fragment, no query, no trailing slash. */
function canonical(address: string): string {
  const url = new URL(address);
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.protocol}//${url.host.toLowerCase()}${path === '' ? '/' : path}`;
}

const refusalFor = (error: unknown): Refusal => {
  if (error instanceof OutboundError && error.problem === 'not_public') return 'not_public';
  if (error instanceof OutboundError && error.problem === 'too_large') return 'not_a_website';
  return 'unreachable';
};

export async function readSite(
  fetcher: Fetcher,
  sourceUrl: string,
  { robotsName, now = Date.now }: ReaderOptions,
): Promise<ReadSite> {
  const start = new URL(sourceUrl);
  const deadline = now() + TOTAL_MS;

  // 1. Ask first. A site without a robots.txt is open; one whose server fails is not asked further.
  let robots: Robots | undefined;
  try {
    const rules = await fetcher.request({
      url: `${start.origin}/robots.txt`,
      maxBytes: 500_000,
      timeoutMs: PAGE_MS,
    });
    if (rules.status >= 500) return { outcome: 'refused', reason: 'unreachable' };
    if (rules.status >= 200 && rules.status < 300 && !rules.contentType.includes('html')) {
      robots = robotsParser(`${start.origin}/robots.txt`, rules.body.toString('utf8'));
    }
  } catch (error) {
    return { outcome: 'refused', reason: refusalFor(error) };
  }
  const mayRead = (address: string): boolean => robots?.isAllowed(address, robotsName) ?? true;
  if (!mayRead(start.toString())) return { outcome: 'refused', reason: 'robots' };

  // 2. Read the first page, then what it links to on the same site, most promising first.
  const pages: ReadPage[] = [];
  const pictures = new Map<string, PictureCandidate>();
  const colours = new Map<string, number>();
  const seen = new Set([canonical(start.toString())]);
  const queue = [{ url: start.toString(), depth: 0, worth: 2 }];
  let skipped = 0;
  let scripted = 0;
  let reviews = 0;

  while (queue.length > 0 && pages.length < READER.maxPages && now() < deadline) {
    queue.sort((a, b) => b.worth - a.worth || a.depth - b.depth);
    const next = queue.shift();
    if (next === undefined) break;
    const first = pages.length === 0 && next.depth === 0;
    if (!mayRead(next.url)) {
      skipped += 1;
      continue;
    }

    let response;
    try {
      response = await fetcher.request({ url: next.url, maxBytes: PAGE_BYTES, timeoutMs: PAGE_MS });
    } catch (error) {
      if (first) return { outcome: 'refused', reason: refusalFor(error) };
      skipped += 1;
      continue;
    }
    if (response.status >= 400) {
      if (first) {
        const sentAway = [401, 403, 407, 429, 451].includes(response.status);
        return { outcome: 'refused', reason: sentAway ? 'turned_away' : 'unreachable' };
      }
      skipped += 1;
      continue;
    }
    if (!response.contentType.includes('html')) {
      if (first) return { outcome: 'refused', reason: 'not_a_website' };
      continue;
    }

    const read = readHtml(response.body.toString('utf8'), response.url);
    if (first && BOT_CHECK.test(`${read.title} ${read.text}`) && read.text.length < 600) {
      return { outcome: 'refused', reason: 'turned_away' };
    }
    if (first && read.scriptShell) return { outcome: 'refused', reason: 'script_built' };
    if (read.scriptFilled > 0) scripted += 1;
    if (read.reviews > 0) reviews += 1;

    pages.push({
      url: response.url.slice(0, 2000),
      title: read.title.slice(0, 300),
      text: read.text.slice(0, READER.pageTextLimit),
    });
    for (const candidate of read.pictures) {
      if (pictures.size < MAX_PICTURES && !pictures.has(candidate.url)) {
        pictures.set(candidate.url, candidate);
      }
    }
    read.colours.forEach((hex, rank) => {
      colours.set(hex, (colours.get(hex) ?? 0) + (5 - rank));
    });

    if (next.depth >= MAX_DEPTH) continue;
    for (const link of read.links) {
      const url = new URL(link);
      if (!sameSite(url.hostname, start.hostname) || NOT_WORTH_READING.test(url.pathname)) continue;
      const address = canonical(link);
      if (seen.has(address)) continue;
      seen.add(address);
      queue.push({
        url: address,
        depth: next.depth + 1,
        worth: WORTH_READING.test(url.pathname) ? 1 : 0,
      });
    }
  }

  if (pages.length === 0) return { outcome: 'refused', reason: 'unreachable' };
  return {
    outcome: 'read',
    pages,
    skipped,
    scripted,
    reviews,
    pictures: [...pictures.values()],
    colours: [...colours.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex),
  };
}
