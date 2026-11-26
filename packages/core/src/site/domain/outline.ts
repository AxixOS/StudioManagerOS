/**
 * What a public page needs to know about the pages around it: the menu, the
 * way home, the pages above it and the same page in other languages. All of it
 * is worked out from the list of LIVE pages, so a draft can never appear in a
 * menu, a breadcrumb or an hreflang tag.
 */
import { pathsAbove } from './path.ts';

/** One live page, as the outline needs it. */
export interface LivePage {
  groupId: string;
  locale: string;
  path: string;
  navOrder: number | null;
  title: string;
}

export interface PageLink {
  title: string;
  path: string;
}

export interface LocalePath {
  locale: string;
  path: string;
}

const byLocale = (first: LocalePath, second: LocalePath): number =>
  first.locale.localeCompare(second.locale);

/**
 * The homepage of each language. The page at `/` is the home; its versions in
 * other languages are the homes of those languages, wherever they live.
 */
export function homesOf(live: readonly LivePage[]): LocalePath[] {
  const root = live.find((page) => page.path === '/');
  if (root === undefined) return [];
  return live
    .filter((page) => page.groupId === root.groupId)
    .map((page) => ({ locale: page.locale, path: page.path }))
    .sort(byLocale);
}

/** The menu of one language: the live pages the studio put in it, in the studio's order. */
export function menuOf(live: readonly LivePage[], locale: string): PageLink[] {
  return live
    .filter((page) => page.locale === locale && page.navOrder !== null)
    .sort(
      (first, second) =>
        (first.navOrder ?? 0) - (second.navOrder ?? 0) || first.path.localeCompare(second.path),
    )
    .map((page) => ({ title: page.title, path: page.path }));
}

/** The same page in other languages. Only live ones: hreflang must name real pairs. */
export function alternatesOf(live: readonly LivePage[], page: LivePage): LocalePath[] {
  return live
    .filter((other) => other.groupId === page.groupId && other.path !== page.path)
    .map((other) => ({ locale: other.locale, path: other.path }))
    .sort(byLocale);
}

/** The way from the homepage of the page's language down to the page above it. */
export function trailOf(live: readonly LivePage[], page: LivePage): PageLink[] {
  const home = homesOf(live).find((entry) => entry.locale === page.locale)?.path;
  const above = pathsAbove(page.path).filter((path) => path !== home);
  const paths = home === undefined || home === page.path ? above : [home, ...above];
  return paths.flatMap((path) => {
    const found = live.find((other) => other.path === path && other.locale === page.locale);
    return found === undefined ? [] : [{ title: found.title, path: found.path }];
  });
}

/**
 * The language to answer in when the address is not a page: that of the
 * homepage the address sits under (`/en/anything` → English), else `fallback`.
 */
export function localeForPath(live: readonly LivePage[], path: string, fallback: string): string {
  const under = homesOf(live)
    .filter((home) => home.path === '/' || path === home.path || path.startsWith(`${home.path}/`))
    .sort((first, second) => second.path.length - first.path.length);
  return under[0]?.locale ?? fallback;
}
