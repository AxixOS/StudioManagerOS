/**
 * HTML of the old system as an outline (ADR 0062): a page its site served, or
 * a blog post's stored HTML. Headings, paragraphs and list items, with links,
 * bold and italic inside them. Nothing is fetched and no script is run.
 *
 * Clients' reviews are found by onboarding's own rule and set apart: the
 * outline keeps a slot where they stood, and their words go to the caller,
 * which keeps them outside the repository.
 */
import * as cheerio from 'cheerio';
import type { Line, Span } from '@studio/core/migration';
import { leaveOutWhatIsNotTheStudio } from '../onboarding/not-the-studio.ts';

type Node = ReturnType<cheerio.CheerioAPI>[number];

/** Not read at all: code, media, controls, and the frame the new site draws itself. */
const UNSEEN = new Set([
  'script',
  'style',
  'noscript',
  'svg',
  'iframe',
  'template',
  'head',
  'img',
  'picture',
  'video',
  'audio',
  'canvas',
  'button',
  'select',
  'option',
  'input',
  'textarea',
  'header',
  'footer',
  'nav',
]);
const BLOCKS = new Set([
  'p',
  'div',
  'section',
  'article',
  'main',
  'aside',
  'ul',
  'ol',
  'table',
  'tr',
  'figure',
  'figcaption',
  'address',
  'dl',
  'dt',
  'dd',
  'form',
  'details',
  'summary',
  'label',
  'hr',
]);
const HEADING = /^h([1-6])$/;

export interface ReviewPiece {
  slot: string;
  heading: string;
  /** Where the reviews were given: on Google, when the piece says so, or to the studio. */
  source: 'google' | 'direct';
  /** Each review as the page showed it: who, what they said, and the stars where there were any. */
  items: { author: string; quote: string; context?: string; rating?: number }[];
}

export interface PageOutline {
  title: string | null;
  description: string | null;
  /** The language the page says it is in, and the addresses it names for its other languages. */
  language: string | null;
  alternates: { language: string; href: string }[];
  /** Where the links of the page's own header menu lead, in their order. */
  menu: string[];
  /** The page's own footer, without its frame: what the new site's footer is made from. */
  footer: Line[];
  /** The Google Analytics measurement ID the page loads, if any. */
  analyticsId: string | null;
  lines: Line[];
  reviews: ReviewPiece[];
}

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Texts of an element in reading order: each leaf of words on its own, a one-letter avatar left out. */
function textsIn($: cheerio.CheerioAPI, card: ReturnType<cheerio.CheerioAPI>): string[] {
  const texts: string[] = [];
  card.find('*').each((_, node) => {
    const element = $(node);
    if (element.is('svg, svg *, script, style, button')) return;
    // A leaf of words: it has text of its own and no element below it that has words.
    const words = tidy(element.text());
    if (
      words === '' ||
      element.children().filter((__, child) => tidy($(child).text()) !== '').length > 0
    )
      return;
    if (words.length <= 1) return;
    texts.push(words);
  });
  return texts;
}

/**
 * The reviews in a piece the review rule found. The cards are the children of
 * the piece's first element with two or more children that each hold words; in
 * each card the longest text is what was said, the first short text after it
 * (or before it, where the name comes first) is who said it, and the next is
 * what it was about. Stars are counted where the card draws them.
 */
function reviewsIn(
  $: cheerio.CheerioAPI,
  piece: ReturnType<cheerio.CheerioAPI>,
): ReviewPiece['items'] {
  // The element with the most children that hold words: a card has fewer than the list of cards.
  const cardsOf = (node: Node): number =>
    $(node)
      .children()
      .filter((__, child) => tidy($(child).text()).length > 40).length;
  const best = piece
    .find('*')
    .addBack()
    .get()
    .filter((node) => cardsOf(node) >= 2)
    .sort((a, b) => cardsOf(b) - cardsOf(a))[0];
  if (best === undefined) return [];
  const grid = $(best);
  const items: ReviewPiece['items'] = [];
  grid.children().each((_, node) => {
    const card = $(node);
    const texts = textsIn($, card);
    const quote = [...texts].sort((a, b) => b.length - a.length)[0];
    if (quote === undefined || quote.length < 20) return;
    const at = texts.indexOf(quote);
    const short = (text: string): boolean => text !== quote && text.length <= 80;
    const after = texts.slice(at + 1).filter(short);
    const before = texts.slice(0, at).filter(short);
    // A name before the words (a Google card) wins over a short text after them (a link, or a testimonial's name).
    const [author, context] = before.length > 0 ? before : after;
    if (author === undefined) return;
    const stars = card.find('svg').length;
    items.push({
      author,
      quote: quote.slice(0, 600),
      ...(context === undefined || context === author ? {} : { context: context.slice(0, 80) }),
      ...(stars >= 1 && stars <= 5 ? { rating: stars } : {}),
    });
  });
  return items.slice(0, 12);
}

function walk(root: Node): Line[] {
  const lines: Line[] = [];
  let spans: Span[] = [];
  let item: { list: number; ordered: boolean } | undefined;
  const lists: { list: number; ordered: boolean }[] = [];
  let listCount = 0;
  let quoted = 0;
  const marks = { bold: 0, italic: 0, href: [] as string[] };

  const flush = (): void => {
    const text = tidy(spans.map((span) => span.text).join(''));
    if (text !== '') {
      if (quoted > 0) lines.push({ kind: 'quote', spans });
      else if (item !== undefined) lines.push({ kind: 'li', ...item, spans });
      else lines.push({ kind: 'p', spans });
    }
    spans = [];
  };
  const write = (text: string): void => {
    if (text === '') return;
    const href = marks.href.at(-1);
    spans.push({
      text,
      ...(href === undefined ? {} : { href }),
      ...(marks.bold > 0 ? { bold: true as const } : {}),
      ...(marks.italic > 0 ? { italic: true as const } : {}),
    });
  };

  const visit = (node: Node): void => {
    if (node.nodeType === 3) {
      write(node.data.replace(/\s+/g, ' '));
      return;
    }
    if (node.nodeType !== 1 || !('attribs' in node)) return;
    const name = node.name.toLowerCase();
    if (name === 'x-reviews') {
      flush();
      lines.push({
        kind: 'reviews',
        slot: node.attribs['data-slot'] ?? '',
        heading: node.attribs['data-heading'] ?? '',
      });
      return;
    }
    // The question of an accordion: a button that asks. Its answer follows, where the page has it.
    if (name === 'button') {
      const question = tidy(cheerio.load(node).text());
      if (question.endsWith('?') && question.length <= 200) {
        flush();
        lines.push({ kind: 'question', spans: [{ text: question }] });
      }
      return;
    }
    if (UNSEEN.has(name)) return;
    if (name === 'br') {
      write(' ');
      return;
    }
    const level = HEADING.exec(name)?.[1];
    if (level !== undefined) {
      flush();
      const saved = item;
      item = undefined;
      const before = lines.length;
      for (const child of node.children) visit(child);
      const text = tidy(spans.map((span) => span.text).join(''));
      spans = [];
      if (text !== '' && lines.length === before) {
        const kind = level === '1' ? 'h1' : level === '2' ? 'h2' : 'h3';
        lines.push({ kind, spans: [{ text }] });
      }
      item = saved;
      return;
    }
    const block = BLOCKS.has(name) || name === 'li' || name === 'blockquote';
    if (block) flush();
    if (name === 'ul' || name === 'ol') lists.push({ list: listCount++, ordered: name === 'ol' });
    const savedItem = item;
    if (name === 'li') item = lists.at(-1) ?? { list: listCount++, ordered: false };
    if (name === 'blockquote' || name === 'q') quoted += 1;
    if (name === 'strong' || name === 'b') marks.bold += 1;
    if (name === 'em' || name === 'i') marks.italic += 1;
    const href = name === 'a' ? node.attribs.href : undefined;
    if (href !== undefined) marks.href.push(href);
    let afterElement = false;
    for (const child of node.children) {
      // Two links side by side are two things: "Gutschein kaufen" and "Termin anfragen".
      const last = spans.at(-1)?.text ?? '';
      if (child.nodeType === 1 && afterElement && last !== '' && !/\s$/.test(last)) write(' ');
      visit(child);
      afterElement = child.nodeType === 1;
    }
    if (name === 'td' || name === 'th') write(' ');
    if (href !== undefined) marks.href.pop();
    if (name === 'strong' || name === 'b') marks.bold -= 1;
    if (name === 'em' || name === 'i') marks.italic -= 1;
    if (block) flush();
    if (name === 'blockquote' || name === 'q') quoted -= 1;
    if (name === 'li') item = savedItem;
    if (name === 'ul' || name === 'ol') lists.pop();
  };
  visit(root);
  flush();
  return lines;
}

/**
 * The outline of a whole page the old site served, its reviews set apart.
 * `slotPrefix` names the page's review slots, so two pages never share one.
 */
export function outlinePage(html: string, slotPrefix: string): PageOutline {
  const $ = cheerio.load(html);
  const reviews: ReviewPiece[] = [];
  leaveOutWhatIsNotTheStudio($, {
    pageHeading: true,
    keep: (piece) => {
      const slot = `${slotPrefix}-${reviews.length + 1}`;
      const heading = tidy(
        piece.is('h1, h2, h3, h4') ? piece.text() : piece.find('h1, h2, h3, h4').first().text(),
      );
      const google = /google/i.test(
        `${piece.text()} ${piece
          .find('a[href]')
          .map((_, a) => $(a).attr('href'))
          .get()
          .join(' ')}`,
      );
      reviews.push({
        slot,
        heading,
        source: google ? 'google' : 'direct',
        items: reviewsIn($, piece),
      });
      piece.before($('<x-reviews>').attr('data-slot', slot).attr('data-heading', heading));
    },
  });
  const body = $('body').get(0);
  return {
    title: tidy($('title').first().text()) || null,
    description: tidy($('meta[name="description"]').attr('content') ?? '') || null,
    language: $('html').attr('lang') ?? null,
    alternates: $('link[rel="alternate"][hreflang]')
      .map((_, link) => ({
        language: $(link).attr('hreflang') ?? '',
        href: $(link).attr('href') ?? '',
      }))
      .get()
      .filter((alternate) => alternate.language !== '' && alternate.href !== ''),
    footer: (() => {
      const inner = $('footer').first().html();
      return inner === null ? [] : outlineFragment(inner);
    })(),
    analyticsId:
      /\b(G-[A-Z0-9]{4,16})\b/.exec(
        $('script').text() + ($('script[src*="googletagmanager"]').attr('src') ?? ''),
      )?.[1] ?? null,
    menu: $('header nav a[href]')
      .map((_, link) => $(link).attr('href') ?? '')
      .get(),
    lines: body === undefined ? [] : walk(body),
    reviews,
  };
}

/** The outline of a fragment of stored HTML, such as a blog post's body. Its reviews stay where they are. */
export function outlineFragment(html: string): Line[] {
  const $ = cheerio.load(`<body>${html}</body>`);
  const body = $('body').get(0);
  return body === undefined ? [] : walk(body);
}
