/**
 * What the head of a public page says about it: its title, its one address,
 * its other languages, and whether a search engine may list it.
 *
 * Every statement comes from stored data. Nothing is written for the studio: a
 * page without a description has none.
 */
import { homeOf, type Page, type Site } from './chrome/header.tsx';
import { pageUrl } from './structured-data.ts';
import { siteTranslator } from './translator.ts';

export interface PageHead {
  title: string;
  description?: string;
  /** The page's one address. An address that is not a page has none. */
  canonical?: string;
  /**
   * The page in each of its languages, its own included, as the protocol asks.
   * Only real pairs: a language is named when that version of the page is live.
   */
  languages: { locale: string; url: string }[];
  /** What a search engine is told. */
  robots: string;
}

/**
 * `indexable`: only a production site may be listed, and never a preview. An
 * address that is not a page is never listed either.
 */
export function pageHead(
  origin: string,
  site: Site,
  page: Page | null,
  indexable: boolean,
): PageHead {
  if (page === null) {
    return {
      title: siteTranslator(site.locale)('notFound.title'),
      languages: [],
      robots: 'noindex',
    };
  }

  const url = pageUrl(origin, page.path);
  const isHome = page.path === homeOf(site);
  return {
    title: page.seoTitle ?? (isHome ? site.name : `${page.title} · ${site.name}`),
    ...(page.seoDescription === null ? {} : { description: page.seoDescription }),
    canonical: url,
    languages:
      page.alternates.length === 0
        ? []
        : [
            { locale: page.locale, url },
            ...page.alternates.map((other) => ({
              locale: other.locale,
              url: pageUrl(origin, other.path),
            })),
          ],
    robots: indexable ? 'index, follow' : 'noindex, nofollow',
  };
}
