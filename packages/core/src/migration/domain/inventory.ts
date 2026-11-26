/**
 * The URL inventory check (ADR 0062): a page of the migrated site passes only
 * if it still looks like itself. Same path, a title and a top-level heading of
 * its own, and at least 90% of the words it carried when the old site was
 * frozen.
 *
 * A link checker proves nothing here: the old site answered every address with
 * its homepage and a 200, so an orphaned page looked healthy. That is why the
 * heading is compared with the homepage's, and the words are counted.
 *
 * The measuring is the old system's own verifier, kept as it was, so the new
 * site is held to exactly the baseline it was measured against: tags, scripts
 * and styles taken out, named entities taken out, words counted between spaces.
 */
import { z } from 'zod';

export const WORD_FLOOR = 0.9;
/** Below this many words in the baseline, the words are not counted: the page was a stub. */
export const WORDS_COUNTED_ABOVE = 80;

export const DISPOSITIONS = ['must-survive', 'functional', 'delete', 'review'] as const;

const entrySchema = z.looseObject({
  path: z.string().startsWith('/'),
  status: z.number().int(),
  finalPath: z.string().nullable().optional(),
  title: z.string().nullable(),
  h1: z.string().nullable(),
  words: z.number().int().min(0),
  disposition: z.enum(DISPOSITIONS),
});

export const inventorySchema = z.looseObject({
  generatedAt: z.string(),
  origin: z.url(),
  urls: z.array(entrySchema).min(1),
});

export type Inventory = z.infer<typeof inventorySchema>;
export type InventoryEntry = z.infer<typeof entrySchema>;

export interface Measured {
  status: number;
  /** Where the answer finally came from, after redirects. */
  finalPath: string;
  title: string | null;
  h1: string | null;
  words: number;
  /** Of those, the words inside its choice lists (`<select>`): a form's options, not its content. */
  selectWords: number;
}

/** The words of some HTML, as the old verifier read them. */
export function wordsOf(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstOf(tag: string, html: string): string | null {
  const found = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(html);
  return found?.[1] === undefined ? null : wordsOf(found[1]).slice(0, 160);
}

const count = (html: string): number => wordsOf(html).split(' ').filter(Boolean).length;

/** The words inside a page's choice lists. */
export const selectWordsOf = (html: string): number =>
  [...html.matchAll(/<select[\s\S]*?<\/select>/gi)].reduce((sum, [list]) => sum + count(list), 0);

/** What a page says about itself: its title, its top-level heading and how many words it carries. */
export function measure(html: string, status: number, finalUrl: string): Measured {
  const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim();
  return {
    status,
    finalPath: new URL(finalUrl).pathname,
    title: title === undefined || title === '' ? null : title,
    h1: firstOf('h1', html),
    words: count(html),
    selectWords: selectWordsOf(html),
  };
}

const withoutSlash = (path: string): string => path.replace(/\/$/, '');

/**
 * Why a page fails, as codes; none when it passes. A trailing slash is not a
 * difference. `homeHeading` is the migrated homepage's own heading.
 */
export function judge(
  want: InventoryEntry,
  got: Measured,
  homeHeading: string | null,
  /** The words inside the old page's choice lists, measured from its captured copy. */
  oldSelectWords = 0,
): string[] {
  const why: string[] = [];
  if (got.status !== 200) why.push(`status:${got.status}`);
  if (withoutSlash(got.finalPath) !== withoutSlash(want.path)) {
    why.push(`redirected:${got.finalPath}`);
  }
  if (got.title === null) why.push('no_title');
  if (got.h1 === null) why.push('no_h1');
  if (got.h1 !== null && homeHeading !== null && got.h1 === homeHeading && want.path !== '/') {
    why.push('homepage');
  }
  // A form's choice lists are not content: their words are left out on both sides (Matt, 25 Nov
  // 2026, ADR 0062). Where neither page has any, this is the frozen rule exactly.
  const wanted = want.words - oldSelectWords;
  const carried = got.words - got.selectWords;
  if (want.words > WORDS_COUNTED_ABOVE && carried < wanted * WORD_FLOOR) {
    why.push(`words:${carried}/${wanted}`);
  }
  return why;
}

export const mustSurvive = (inventory: Inventory): InventoryEntry[] =>
  inventory.urls.filter((entry) => entry.disposition === 'must-survive');

export interface Failure {
  path: string;
  why: string[];
}

/**
 * Checks every page that must survive against a site, five at a time. `fetchPage`
 * follows redirects and says where it ended. The number of failures is the
 * check's exit code.
 */
export async function checkInventory(
  inventory: Inventory,
  fetchPage: (path: string) => Promise<{ html: string; status: number; finalUrl: string }>,
  /** Words inside each old page's choice lists, by its path in the inventory (`selects.json`). */
  oldSelectWords: Readonly<Record<string, number>> = {},
): Promise<{ checked: number; homeHeading: string | null; failures: Failure[] }> {
  const read = async (path: string): Promise<Measured> => {
    const page = await fetchPage(path);
    return measure(page.html, page.status, page.finalUrl);
  };
  const home = await read('/');
  const must = mustSurvive(inventory);
  const queue = [...must];
  const failures: Failure[] = [];
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let want = queue.shift(); want !== undefined; want = queue.shift()) {
        try {
          const why = judge(want, await read(want.path), home.h1, oldSelectWords[want.path] ?? 0);
          if (why.length > 0) failures.push({ path: want.path, why });
        } catch (error) {
          failures.push({
            path: want.path,
            why: [
              `unreachable:${(error instanceof Error ? error.message : 'unknown').slice(0, 50)}`,
            ],
          });
        }
      }
    }),
  );
  failures.sort((a, b) => a.path.localeCompare(b.path));
  return { checked: must.length, homeHeading: home.h1, failures };
}
