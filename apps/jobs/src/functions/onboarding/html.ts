/**
 * One page of a studio's website, taken apart: its text with headings and
 * list items marked, the links that lead on, the photographs it shows and the
 * colours it names. Nothing is fetched here and no script is run: this reads
 * the HTML a server sent, as a search engine would.
 */
import * as cheerio from 'cheerio';
import { leaveOutWhatIsNotTheStudio, withoutPlaceholders } from './not-the-studio.ts';

type Node = ReturnType<cheerio.CheerioAPI>[number];

export interface PictureCandidate {
  url: string;
  /** What the site itself says the picture shows, or empty. */
  alt: string;
}

export interface ReadHtml {
  title: string;
  /** Headings as `#`, `##`, `###`; list items as `-`; a quotation as `>`; one paragraph per line. */
  text: string;
  links: string[];
  pictures: PictureCandidate[];
  /** Colours the page's own styles name, most used first, without greys. */
  colours: string[];
  /** Whether the page is an empty frame that a script would fill in the browser. */
  scriptShell: boolean;
  /** In how many places clients' reviews were left out. Their words are not kept. */
  reviews: number;
  /** How many lines only said that something was on its way: a part a script fills in. */
  scriptFilled: number;
}

const UNSEEN = new Set([
  'script',
  'style',
  'noscript',
  'svg',
  'iframe',
  'template',
  'nav',
  'select',
  'button',
  'head',
]);
const BLOCKS = new Set([
  'p',
  'div',
  'section',
  'article',
  'main',
  'aside',
  'header',
  'footer',
  'ul',
  'ol',
  'table',
  'tr',
  'blockquote',
  'figure',
  'figcaption',
  'address',
  'dl',
  'dt',
  'dd',
  'li',
  'br',
  'hr',
  'form',
  'details',
  'summary',
  'h5',
  'h6',
]);
/** Not photographs of the studio's work: marks, buttons and tracking pixels. */
const NOT_A_PHOTOGRAPH = /logo|icon|avatar|sprite|pixel|badge|placeholder|spinner|flag|emoji/i;

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The words of a heading on one line. Two parts set side by side stay two words. */
function inOneLine(root: Node): string {
  let text = '';
  const walk = (node: Node, afterElement: boolean): void => {
    if (node.nodeType === 3) {
      text += node.data;
      return;
    }
    if (node.nodeType !== 1 || !('attribs' in node)) return;
    if (afterElement && text !== '' && !/\s$/.test(text)) text += ' ';
    if (node.name.toLowerCase() === 'br') text += ' ';
    let previous = false;
    for (const child of node.children) {
      walk(child, previous);
      previous = child.nodeType === 1;
    }
  };
  walk(root, false);
  return tidy(text);
}

function textOf(root: Node | undefined): string {
  const lines: string[] = [];
  let current = '';
  let itemMark = '';
  // Inside a quotation, every line is somebody else's words: a client's remark, a press quote.
  let quoted = 0;
  const flush = (): void => {
    const line = tidy(current);
    if (line !== '') lines.push((quoted > 0 ? '> ' : '') + itemMark + line);
    if (line !== '') itemMark = '';
    current = '';
  };
  const walk = (node: Node): void => {
    // By the DOM's own numbers: 3 is text, 1 is an element. Comments and the rest are not read.
    if (node.nodeType === 3) {
      current += node.data;
      return;
    }
    // Only an element has attributes: this leaves out comments, doctypes and processing instructions.
    if (node.nodeType !== 1 || !('attribs' in node)) return;
    const name = node.name.toLowerCase();
    if (UNSEEN.has(name)) return;
    const level = /^h([1-4])$/.exec(name)?.[1];
    if (level !== undefined) {
      flush();
      const heading = inOneLine(node);
      if (heading !== '') lines.push(`${'#'.repeat(Math.min(3, Number(level)))} ${heading}`);
      return;
    }
    // A quotation is a line of its own, also the short kind inside a sentence: what
    // stands before it is written out first, and what it says is written out with its mark.
    const quotation = name === 'blockquote' || name === 'q';
    const block = BLOCKS.has(name) || quotation;
    if (block) flush();
    if (name === 'li') itemMark = '- ';
    if (quotation) quoted += 1;
    let afterElement = false;
    for (const child of node.children) {
      // Two links or buttons side by side are two things, not one word:
      // "Gutschein verschenken" and "Beratung anfragen", not "verschenkenBeratung".
      if (child.nodeType === 1 && afterElement && current !== '' && !/\s$/.test(current)) {
        current += ' ';
      }
      walk(child);
      afterElement = child.nodeType === 1;
    }
    // The cells of a table row stay on one line: "Familienshooting 290 €".
    if (name === 'td' || name === 'th') current += ' ';
    if (block) flush();
    if (quotation) quoted -= 1;
    if (name === 'li') itemMark = '';
  };
  if (root !== undefined) walk(root);
  flush();
  return lines.join('\n');
}

/** What the page states about the business in its structured data, as plain lines. */
function structuredFacts($: cheerio.CheerioAPI): string[] {
  const facts: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const node = value as Record<string, unknown>;
    visit(node['@graph']);
    const type = JSON.stringify(node['@type'] ?? '');
    if (!/Business|Organization|Photograph|Store|ProfessionalService/i.test(type)) return;
    const address = node.address as Record<string, unknown> | undefined;
    for (const fact of [node.name, address?.addressLocality, node.telephone, node.email]) {
      if (typeof fact === 'string' && tidy(fact) !== '') facts.push(tidy(fact).slice(0, 200));
    }
  };
  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      visit(JSON.parse($(element).text()));
    } catch {
      // Structured data that is not valid JSON says nothing.
    }
  });
  return [...new Set(facts)];
}

/** The largest candidate of a `srcset`, or nothing. */
function largestOf(srcset: string | undefined): string | undefined {
  const candidates = (srcset ?? '')
    .split(',')
    .map((entry) => entry.trim().split(/\s+/))
    .map(([url, size]) => ({ url, width: Number.parseFloat(size ?? '0') || 0 }))
    // An image without a `srcset` has no candidate here: its `src` is used.
    .filter(
      (entry): entry is { url: string; width: number } =>
        typeof entry.url === 'string' && entry.url !== '',
    )
    .sort((a, b) => b.width - a.width);
  return candidates[0]?.url;
}

function coloursOf($: cheerio.CheerioAPI): string[] {
  const styles = [
    $('meta[name="theme-color"]').attr('content') ?? '',
    $('style').text(),
    ...$('[style]')
      .map((_, element) => $(element).attr('style') ?? '')
      .get(),
  ].join(' ');
  const counts = new Map<string, number>();
  for (const [found] of styles.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    // "#a42" is short for "#aa4422".
    const hex =
      found.length === 4 ? `#${[1, 2, 3].map((at) => found.charAt(at).repeat(2)).join('')}` : found;
    const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
    // A grey, a white or a black is not a studio's colour.
    if (Math.max(r ?? 0, g ?? 0, b ?? 0) - Math.min(r ?? 0, g ?? 0, b ?? 0) < 40) continue;
    counts.set(hex.toUpperCase(), (counts.get(hex.toUpperCase()) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([hex]) => hex);
}

export function readHtml(html: string, pageUrl: string): ReadHtml {
  const $ = cheerio.load(html);
  const absolute = (href: string | undefined): string | undefined => {
    if (href === undefined || href.trim() === '' || href.startsWith('data:')) return undefined;
    if (!URL.canParse(href, pageUrl)) return undefined;
    const url = new URL(href, pageUrl);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined;
  };

  const facts = structuredFacts($);
  // Where the page leads is asked first: a link in the reviews is still a link of the site.
  const links = [
    ...new Set(
      $('a[href]')
        .map((_, element) => absolute($(element).attr('href')))
        .get()
        .filter((href): href is string => typeof href === 'string'),
    ),
  ];
  // Then what is not the studio speaking goes, before any text or picture is taken.
  const { reviews } = leaveOutWhatIsNotTheStudio($);
  const read = withoutPlaceholders(textOf($('body').get(0)).split('\n'));
  const body = read.lines.join('\n');
  const scripts = $('script[src]').length;
  const shellRoot = $('#root, #app, #__next, #__nuxt, app-root, [data-reactroot]').length > 0;

  const pictures: PictureCandidate[] = [];
  const seen = new Set<string>();
  const add = (source: string | undefined, alt: string): void => {
    const url = absolute(source);
    if (url === undefined || seen.has(url)) return;
    if (/\.(svg|gif|ico)(\?|$)/i.test(url) || NOT_A_PHOTOGRAPH.test(url)) return;
    seen.add(url);
    pictures.push({ url, alt: tidy(alt).slice(0, 300) });
  };
  $('img').each((_, element) => {
    const img = $(element);
    const alt = img.attr('alt') ?? '';
    if (NOT_A_PHOTOGRAPH.test(`${img.attr('class') ?? ''} ${img.attr('id') ?? ''} ${alt}`)) return;
    const width = Number(img.attr('width') ?? 0);
    if (width > 0 && width < 300) return;
    add(
      largestOf(img.attr('srcset') ?? img.attr('data-srcset')) ??
        img.attr('src') ??
        img.attr('data-src') ??
        img.attr('data-lazy-src'),
      alt,
    );
  });

  return {
    title: tidy(
      $('title').first().text() || $('meta[property="og:site_name"]').attr('content') || '',
    ),
    text: [...facts, body].filter((part) => part !== '').join('\n'),
    links,
    pictures,
    colours: coloursOf($),
    scriptShell: tidy(body).length < 200 && (shellRoot || scripts >= 3),
    reviews,
    scriptFilled: read.dropped,
  };
}
