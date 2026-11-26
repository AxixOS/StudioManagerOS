import type { SitePageDto } from '@studio/core';
import type { ReactNode } from 'react';
import { CONTAINER } from '../parts/section.tsx';
import { LANGUAGE_NAMES, type SiteLocale, type SiteTranslate } from '../translator.ts';

export type Site = SitePageDto['site'];
export type Page = NonNullable<SitePageDto['page']>;

/**
 * Where the other languages are from here: the page's own translation if there
 * is one, else that language's homepage.
 */
export function languageLinks(
  site: Site,
  page: Page | null,
): { locale: SiteLocale; path: string }[] {
  return site.homes
    .filter((home) => home.locale !== site.locale)
    .map((home) => ({
      locale: home.locale,
      path: page?.alternates.find((other) => other.locale === home.locale)?.path ?? home.path,
    }));
}

/** The homepage in the language of this answer. */
export const homeOf = (site: Site): string =>
  site.homes.find((home) => home.locale === site.locale)?.path ?? '/';

// Every link in the header is at least 44 px tall, with room around it.
const LINK =
  'inline-flex min-h-11 items-center text-base font-medium no-underline hover:text-brand aria-[current=page]:text-brand aria-[current=page]:underline aria-[current=page]:underline-offset-8';

interface Props {
  site: Site;
  /** The page being shown, or `null` on a "not found" page. */
  page: Page | null;
  t: SiteTranslate;
}

/**
 * The studio's name, the menu and the way to the other languages.
 *
 * The menu is a plain row of links. On a narrow screen it moves below the name
 * and wraps; nothing is hidden behind a button, so nothing needs a script to be
 * reached. The reading order is always name, menu, languages.
 */
export function SiteHeader({ site, page, t }: Props): ReactNode {
  const languages = languageLinks(site, page);
  return (
    <header className="border-b border-line bg-ground">
      <div
        className={`${CONTAINER} grid grid-cols-[1fr_auto] items-center gap-x-8 py-2 md:grid-cols-[auto_1fr_auto] md:py-3`}
      >
        <a
          href={homeOf(site)}
          className="col-start-1 row-start-1 inline-flex min-h-11 items-center font-heading text-xl font-semibold tracking-tight text-heading no-underline"
        >
          {site.name}
        </a>
        {site.menu.length > 0 && (
          <nav
            aria-label={t('chrome.menu')}
            className="col-span-2 col-start-1 row-start-2 md:col-span-1 md:col-start-2 md:row-start-1 md:justify-self-end"
          >
            <ul className="flex flex-wrap gap-x-6 md:gap-x-7">
              {site.menu.map((link) => (
                <li key={link.path}>
                  <a
                    href={link.path}
                    className={`${LINK} text-ink`}
                    aria-current={link.path === page?.path ? 'page' : undefined}
                  >
                    {link.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {languages.length > 0 && (
          <nav
            aria-label={t('chrome.languages')}
            className="col-start-2 row-start-1 justify-self-end md:col-start-3"
          >
            <ul className="flex gap-x-5">
              {languages.map((language) => (
                <li key={language.locale}>
                  <a
                    href={language.path}
                    lang={language.locale}
                    hrefLang={language.locale}
                    className={`${LINK} text-muted`}
                  >
                    {LANGUAGE_NAMES[language.locale]}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
    </header>
  );
}
