/**
 * Which blog posts a list of posts shows: the site's, in the language of the
 * page the list is on, newest first. Worked out from the same list of pages as
 * the menu, so a list on a live page shows live posts only.
 */
import { localDate } from './document.ts';

/** One page, as a list of posts needs it. */
export interface PostCandidate {
  kind: string;
  locale: string;
  path: string;
  title: string;
  seoDescription: string | null;
  /** When the page first went public. A post that never was has none, and comes first in a preview. */
  firstPublishedAt: Date | null;
}

export interface PostLine {
  title: string;
  path: string;
  /** The day it went public, in the studio's time zone. */
  published: string | null;
  description: string | null;
}

/**
 * The newest `limit` posts in `locale`, leaving out the page the list is on.
 * Posts of the same moment keep a fixed order, by their address.
 */
export function postsFor(
  pages: readonly PostCandidate[],
  options: { locale: string; limit: number; except: string; timeZone: string },
): PostLine[] {
  const when = (page: PostCandidate): number =>
    page.firstPublishedAt?.getTime() ?? Number.POSITIVE_INFINITY;
  return pages
    .filter(
      (page) =>
        page.kind === 'post' && page.locale === options.locale && page.path !== options.except,
    )
    .sort((first, second) => when(second) - when(first) || first.path.localeCompare(second.path))
    .slice(0, options.limit)
    .map((page) => ({
      title: page.title,
      path: page.path,
      published:
        page.firstPublishedAt === null ? null : localDate(page.firstPublishedAt, options.timeZone),
      description: page.seoDescription,
    }));
}
