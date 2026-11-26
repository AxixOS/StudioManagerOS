import type { ReactNode } from 'react';
import type { BookingContext, FormContext, VoucherShopContext } from '../blocks/context.ts';
import { Blocks } from '../blocks/index.tsx';
import { RichTextBody } from '../parts/rich-text.tsx';
import { CONTAINER } from '../parts/section.tsx';
import { siteTranslator, type SiteTranslate } from '../translator.ts';
import { formatDay } from './day.ts';
import { homeOf, SiteHeader, type Page, type Site } from './header.tsx';

/** The id of the page's main content: the target of the skip link. */
export const MAIN_ID = 'site-main';

/** The first thing a keyboard reaches: a way past the header. Invisible until it has focus. */
function SkipLink({ t }: { t: SiteTranslate }): ReactNode {
  return (
    <a
      href={`#${MAIN_ID}`}
      className="sr-only rounded-site bg-brand px-4 py-3 font-semibold text-on-brand no-underline focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-10"
    >
      {t('chrome.skipToContent')}
    </a>
  );
}

/** Where the page sits in the site. Shown from the second level down; a top-level page has the menu. */
function Breadcrumbs({ page, t }: { page: Page; t: SiteTranslate }): ReactNode {
  if (page.trail.length < 2) return null;
  return (
    <nav aria-label={t('chrome.breadcrumbs')} className={`${CONTAINER} pt-6`}>
      <ol className="flex flex-wrap items-center gap-x-2 text-base text-muted">
        {page.trail.map((link) => (
          <li key={link.path} className="flex items-center gap-x-2">
            <a
              href={link.path}
              className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-brand"
            >
              {link.title}
            </a>
            <span aria-hidden="true">/</span>
          </li>
        ))}
        <li aria-current="page" className="text-ink">
          {page.title}
        </li>
      </ol>
    </nav>
  );
}

interface FrameProps {
  site: Site;
  /** The page being shown, or `null` when the address is not a page. */
  page: Page | null;
  children: ReactNode;
}

/**
 * Everything around a page's content: skip link, header, main and footer. The
 * same on every page of a site, and around its "not found" page too.
 */
export function SiteFrame({ site, page, children }: FrameProps): ReactNode {
  const t = siteTranslator(site.locale);
  return (
    <>
      <SkipLink t={t} />
      <SiteHeader site={site} page={page} t={t} />
      <main id={MAIN_ID}>{children}</main>
      <footer className="border-t border-line bg-ground">
        {site.footer !== null && (
          // The studio's own words for the foot of every page: its address, opening hours and links.
          <div className={`${CONTAINER} pt-10 text-base text-ink`}>
            <RichTextBody document={site.footer} />
          </div>
        )}
        <div
          className={`${CONTAINER} flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-10 text-base text-muted`}
        >
          <p>{t('chrome.rights', { year: String(site.year), name: site.name })}</p>
          {(site.legal.length > 0 || site.analyticsId !== null) && (
            <nav aria-label={t('chrome.legal')}>
              <ul className="flex flex-wrap items-center gap-x-6">
                {site.legal.map((link) => (
                  <li key={link.path}>
                    <a
                      href={link.path}
                      className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-brand"
                    >
                      {link.title}
                    </a>
                  </li>
                ))}
                {site.analyticsId !== null && (
                  // Shown by the consent notice's own script: without it there is nothing to change.
                  <li>
                    <button
                      type="button"
                      data-consent-open
                      hidden
                      className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-4 hover:text-brand"
                    >
                      {t('consent.settings')}
                    </button>
                  </li>
                )}
              </ul>
            </nav>
          )}
        </div>
      </footer>
    </>
  );
}

/** "Published on …", under a blog post's title. Other kinds of page say nothing of the kind. */
function PublishedOn({ page, t }: { page: Page; t: SiteTranslate }): ReactNode {
  if (page.kind !== 'post' || page.published === null) return null;
  // With `dateTime` given, a `<time>` may hold words around the date: machines read the attribute.
  return (
    <p className="mt-4 text-base text-muted">
      <time dateTime={page.published}>
        {t('post.published', { date: formatDay(page.published, page.locale) })}
      </time>
    </p>
  );
}

/**
 * What goes inside the frame for a page: its blocks, drawn by the one renderer.
 * `mediaUrl` is the address uploaded photographs are read from.
 */
export function PageContent({
  page,
  mediaUrl,
  forms,
  booking,
  vouchers,
}: {
  page: Page;
  mediaUrl: string;
  /** What the page's forms need to be sent; absent where nothing may be sent. */
  forms?: FormContext;
  /** What the page's booking blocks need; absent where nothing may be booked. */
  booking?: BookingContext;
  /** What the page's voucher shops need; absent where nothing may be bought. */
  vouchers?: VoucherShopContext;
}): ReactNode {
  const t = siteTranslator(page.locale);
  const opensWithHero = page.blocks[0]?.type === 'hero';
  return (
    <>
      <Breadcrumbs page={page} t={t} />
      {/* A page always has exactly one top heading: the hero's, or else its title. */}
      {!opensWithHero && (
        <div className={`${CONTAINER} pt-12 pb-8 sm:pt-16 sm:pb-10`}>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{page.title}</h1>
          <PublishedOn page={page} t={t} />
        </div>
      )}
      {opensWithHero && page.kind === 'post' && page.published !== null && (
        // A post that opens with a picture says its day above it, where the title would be.
        <div className={`${CONTAINER} pt-6`}>
          <PublishedOn page={page} t={t} />
        </div>
      )}
      <Blocks
        blocks={page.blocks}
        context={{
          locale: page.locale,
          t,
          media: { pictures: page.pictures, baseUrl: mediaUrl },
          posts: page.posts,
          ...(forms === undefined ? {} : { forms }),
          ...(booking === undefined ? {} : { booking }),
          ...(vouchers === undefined ? {} : { vouchers }),
        }}
      />
    </>
  );
}

/** What goes inside the frame at an address that is not a page, in the site's own language. */
export function NotFoundContent({ site }: { site: Site }): ReactNode {
  const t = siteTranslator(site.locale);
  return (
    <div className={`${CONTAINER} py-24 text-center sm:py-32`}>
      <p className="text-sm font-semibold tracking-widest text-muted">404</p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">
        {t('notFound.heading')}
      </h1>
      <p className="mx-auto mt-5 max-w-md text-lg text-muted">{t('notFound.body')}</p>
      <p className="mt-8">
        <a
          href={homeOf(site)}
          className="inline-flex min-h-11 items-center justify-center rounded-site bg-brand px-5 py-2.5 font-semibold text-on-brand no-underline hover:bg-brand-strong"
        >
          {t('notFound.home')}
        </a>
      </p>
    </div>
  );
}

/** One whole public page: the frame with the page's content, or with "not found". */
export function SitePage({
  site,
  page,
  mediaUrl,
  forms,
  booking,
  vouchers,
  content,
}: {
  site: Site;
  page: Page | null;
  mediaUrl: string;
  forms?: FormContext;
  booking?: BookingContext;
  vouchers?: VoucherShopContext;
  /** A page of the platform's own, drawn in the studio's frame: a client's link to a booking. */
  content?: ReactNode;
}): ReactNode {
  return (
    <SiteFrame site={site} page={page}>
      {content !== undefined ? (
        content
      ) : page === null ? (
        <NotFoundContent site={site} />
      ) : (
        <PageContent
          page={page}
          mediaUrl={mediaUrl}
          {...(forms === undefined ? {} : { forms })}
          {...(booking === undefined ? {} : { booking })}
          {...(vouchers === undefined ? {} : { vouchers })}
        />
      )}
    </SiteFrame>
  );
}
