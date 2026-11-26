// Makes a studio's content pack from its captured pages (ADR 0062).
//
//   pnpm --filter @studio/jobs migration:pack <pack folder>
//
// Reads what `migration:capture` kept in `.local/migration/<pack>/html/` and
// writes, per page, its blocks to `<pack folder>/pages/<page>.json`: committed,
// the studio's own public words. Clients' reviews, with their names, go to
// `.local/migration/<pack>/reviews.json` and never into the repository; the
// pack keeps an empty slot where they stood.
//
// Prints counts only, never a page's words: the screen is recorded.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  blocksFromOutline,
  docFromOutline,
  inventorySchema,
  mustSurvive,
  outlineWords,
  selectWordsOf,
  type PackPage,
  type PackSite,
} from '@studio/core/migration';
import { outlinePage, type ReviewPiece } from '../../src/functions/migration/outline.ts';
import { capturedFile, isPost } from './pack-files.ts';

const pack = process.argv[2];
if (pack === undefined) {
  console.error('usage: migration:pack <pack folder>');
  process.exit(1);
}
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const packDir = resolve(root, pack);
const local = join(root, '.local', 'migration', basename(packDir));
const inventory = inventorySchema.parse(
  JSON.parse(readFileSync(join(packDir, 'url-inventory.json'), 'utf8')),
);

/** One spelling for an address of the new site: no slash at the end, `/` alone for the homepage. */
const spelling = (path: string): string => path.replace(/\/+$/, '') || '/';
const localeOf = (path: string): 'de' | 'en' => (/^\/en(\/|$)/.test(path) ? 'en' : 'de');
const origin = new URL(inventory.origin);

/** The old header menu of each language, read from its homepage: where each page stood. */
const menus = new Map<string, string[]>();
/** The homepages the capture holds: a site in one language has no English one. */
const homes = ['/', '/en/'].filter((home) => existsSync(join(local, 'html', capturedFile(home))));
for (const home of homes) {
  const html = readFileSync(join(local, 'html', capturedFile(home)), 'utf8');
  const menu = outlinePage(html, 'menu')
    .menu.filter((href) => href.startsWith('/'))
    .map(spelling);
  menus.set(localeOf(home), [...new Set(menu)]);
}

/** The foot of the pages in each language, and the analytics ID, read from each homepage. */
const siteFile = join(packDir, 'site.json');
// An ID the old site loads only after consent is not in the page it served: it is kept from the file.
const kept = existsSync(siteFile)
  ? (JSON.parse(readFileSync(siteFile, 'utf8')) as PackSite).analyticsId
  : null;
const site: PackSite = { footer: {}, analyticsId: null };
for (const home of homes) {
  const read = outlinePage(readFileSync(join(local, 'html', capturedFile(home)), 'utf8'), 'site');
  const { doc } = docFromOutline(read.footer);
  if (doc !== null) site.footer[localeOf(home)] = doc;
  site.analyticsId ??= read.analyticsId;
}

/** Answers the old pages held only in their code, by question (from `migration:faq`). */
const faqFile = join(packDir, 'supplements', 'faq.json');
const answers = new Map<string, string>(
  existsSync(faqFile)
    ? (['de', 'en'] as const).flatMap((language) =>
        (
          JSON.parse(readFileSync(faqFile, 'utf8')) as Record<
            'de' | 'en',
            { question: string; answer: string }[]
          >
        )[language].map((entry) => [entry.question, entry.answer] as const),
      )
    : [],
);

/** The new site's own blocks for what the old pages' script drew: a form, the voucher shop. */
const blocksFile = join(packDir, 'supplements', 'blocks.json');
const added: Record<string, Record<string, unknown>[]> = existsSync(blocksFile)
  ? (
      JSON.parse(readFileSync(blocksFile, 'utf8')) as {
        pages: Record<string, Record<string, unknown>[]>;
      }
    ).pages
  : {};

/** Words inside each old page's choice lists, by its inventory address: the check leaves them out. */
const selects: Record<string, number> = {};

const pages: PackPage[] = [];
const reviews: ReviewPiece[] = [];
for (const entry of mustSurvive(inventory)) {
  if (isPost(entry.path)) continue;
  const html = readFileSync(join(local, 'html', capturedFile(entry.path)), 'utf8');
  const slug = capturedFile(entry.path).replace(/\.html$/, '');
  const inLists = selectWordsOf(html);
  if (inLists > 0) selects[entry.path] = inLists;
  const outline = outlinePage(html, slug === '_' ? 'home' : slug);
  const converted = blocksFromOutline(outline.lines, { answers });
  reviews.push(...outline.reviews);
  // A slot says how many reviews and words stood in it, so invented ones of the same length can stand in.
  const blocks = converted.blocks.map((block) => {
    const piece = outline.reviews.find((found) => found.slot === block.slot);
    if (block.type !== 'reviews' || piece === undefined) return block;
    const wordsIn = (text: string): number => text.split(/\s+/).filter(Boolean).length;
    const words = piece.items.reduce(
      (n, item) => n + wordsIn(item.quote) + wordsIn(item.author) + wordsIn(item.context ?? ''),
      0,
    );
    return { ...block, count: piece.items.length, words };
  });
  const { problems } = converted;
  // After the opening, where the old page showed its form or its shop.
  const own = added[spelling(entry.path)] ?? [];
  if (own.length > 0) blocks.splice(blocks[0]?.type === 'hero' ? 1 : 0, 0, ...own);
  const locale = localeOf(entry.path);
  // The German page an English one translates, as the old page named it.
  const german = outline.alternates.find((alternate) => alternate.language === 'de');
  const germanPath =
    locale === 'en' && german !== undefined && URL.canParse(german.href, origin)
      ? spelling(new URL(german.href, origin).pathname)
      : undefined;
  pages.push({
    path: spelling(entry.path),
    locale,
    title: (entry.h1 ?? outline.title ?? slug).slice(0, 80),
    seoTitle: outline.title,
    seoDescription: outline.description,
    navOrder: (() => {
      const at = menus.get(locale)?.indexOf(spelling(entry.path)) ?? -1;
      if (at >= 0) return at;
      // The old site's English header led to the German pages of its menu: here the English
      // site's menu is their translations, in the same places.
      const translated =
        germanPath === undefined ? -1 : (menus.get('de')?.indexOf(germanPath) ?? -1);
      return translated < 0 ? null : translated;
    })(),
    ...(germanPath === undefined || germanPath === spelling(entry.path)
      ? {}
      : { translationOf: germanPath }),
    blocks,
    problems,
    words: outlineWords(outline.lines),
  });
}

// Clients' names never enter the repository (Matt, 25 Nov 2026). A testimonial the review rule
// did not find, written into a page's text, is taken out: by the names of the reviews found
// elsewhere, and by its stars. The studio's own name, which its footer carries, is not a client's.
const footerText = JSON.stringify(site.footer);
const clientNames = [
  ...new Set(reviews.flatMap((piece) => piece.items.map((item) => item.author.trim()))),
].filter((name) => name.split(/\s+/).length >= 2 && name.length >= 6 && !footerText.includes(name));
const textIn = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : Array.isArray(value)
      ? value.map(textIn).join(' ')
      : typeof value === 'object' && value !== null
        ? Object.entries(value)
            .filter(([key]) => key !== 'type' && key !== 'attrs' && key !== 'marks')
            .map(([, inner]) => textIn(inner))
            .join(' ')
        : '';
const namesAClient = (text: string): boolean =>
  /^\s*[★☆]/.test(text) || clientNames.some((name) => text.includes(name));
let removed = 0;
const TEXT_NODES = new Set(['paragraph', 'heading', 'listItem']);
function scrub(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((item) => {
        const node = item as { type?: string; question?: string };
        const isText = TEXT_NODES.has(node.type ?? '') || typeof node.question === 'string';
        if (isText && namesAClient(textIn(item))) {
          removed += 1;
          return false;
        }
        return true;
      })
      .map(scrub)
      .filter((item) => {
        // A list that lost every item is no list.
        const node = item as { type?: string; content?: unknown[] };
        return !(
          ['bulletList', 'orderedList'].includes(node.type ?? '') && node.content?.length === 0
        );
      });
  }
  if (typeof value !== 'object' || value === null) return value;
  const node = { ...(value as Record<string, unknown>) };
  for (const [key, inner] of Object.entries(node)) node[key] = scrub(inner);
  if (node.type === 'hero' && typeof node.text === 'string' && namesAClient(node.text)) {
    delete node.text;
    removed += 1;
  }
  if (node.type === 'reviews' && typeof node.heading === 'string' && namesAClient(node.heading)) {
    node.heading = '';
    removed += 1;
  }
  return node;
}
for (const page of pages) {
  page.blocks = (scrub(page.blocks) as Record<string, unknown>[]).filter((block) => {
    const body = block.body as { content?: unknown[] } | undefined;
    const items = block.items as unknown[] | undefined;
    return !(
      (block.type === 'rich-text' && body?.content?.length === 0) ||
      (block.type === 'faq' && items?.length === 0)
    );
  });
}
console.log(`client names: ${String(removed)} places taken out of the pages`);

rmSync(join(packDir, 'pages'), { recursive: true, force: true });
mkdirSync(join(packDir, 'pages'), { recursive: true });
for (const page of pages) {
  const file = capturedFile(page.path).replace(/\.html$/, '.json');
  writeFileSync(join(packDir, 'pages', file), `${JSON.stringify(page, null, 2)}\n`);
}
site.analyticsId ??= kept;
writeFileSync(siteFile, `${JSON.stringify(site, null, 2)}\n`);
writeFileSync(join(packDir, 'selects.json'), `${JSON.stringify(selects, null, 2)}\n`);
writeFileSync(join(local, 'reviews.json'), `${JSON.stringify(reviews, null, 2)}\n`);

const problems = pages.flatMap((page) => page.problems);
console.log(
  `${pages.length} pages, ${pages.reduce((n, page) => n + page.blocks.length, 0)} blocks`,
);
console.log(
  `${reviews.length} review slots, ${reviews.reduce((n, piece) => n + piece.items.length, 0)} reviews kept apart`,
);
console.log(
  `problems: ${problems.length === 0 ? 'none' : [...new Set(problems)].map((code) => `${code} ×${problems.filter((p) => p === code).length}`).join(', ')}`,
);
