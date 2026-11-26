/**
 * When the demo content changes, a development database that was seeded
 * earlier still says the old words. This decides, page by page, whether the
 * seed may write the new ones, so that nobody has to throw a database away to
 * see them.
 *
 * The rule: the seed rewrites a page only while the seed is its only author.
 * Once a person has saved a version of it, the page is theirs.
 */
import type { DemoPage } from './build.ts';

/** The seed, writing the demo content itself. */
export const SEED = 'seed';
/** The seed, putting photographs in place of the drawn pictures. */
export const SEED_PHOTOGRAPHS = 'seed-photographs';

/** What the seed needs to know about one version of a page. */
export interface WrittenVersion {
  createdByType: string;
  createdById: string;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  blocks: unknown;
}

/** The same JSON whatever order its keys come back in: the database sorts them its own way. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const document = (page: Pick<WrittenVersion, 'title' | 'seoTitle' | 'seoDescription' | 'blocks'>) =>
  canonical({
    title: page.title,
    seoTitle: page.seoTitle,
    seoDescription: page.seoDescription,
    blocks: page.blocks,
  });

/**
 * Whether the seed should write `page` as a new version, given every version
 * the page has, newest first.
 */
export function isOutOfDate(versions: readonly WrittenVersion[], page: DemoPage): boolean {
  const bySeed = (version: WrittenVersion): boolean =>
    version.createdByType === 'system' &&
    (version.createdById === SEED || version.createdById === SEED_PHOTOGRAPHS);
  if (!versions.every(bySeed)) return false;
  // Photographs in place of drawings are not a change of content: look past those versions.
  const written = versions.find((version) => version.createdById === SEED);
  return written !== undefined && document(written) !== document(page);
}
