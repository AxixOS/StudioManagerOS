import type { ReactNode } from 'react';
import type { BookingContext, FormContext, VoucherShopContext } from './blocks/context.ts';
import { ConsentNotice } from './chrome/consent.tsx';
import { SitePage } from './chrome/frame.tsx';
import type { Page, Site } from './chrome/header.tsx';
import { pageHead } from './head.ts';
import { siteIcon } from './seo.ts';
import { structuredDataJson } from './structured-data.ts';
import { lookCss } from './theme.ts';
import { siteTranslator } from './translator.ts';

/** What the platform says above a preview, to the studio's own people, in their language. */
export interface PreviewNotice {
  label: string;
  banner: string;
  leave: string;
  /** Where "leave" leads: the same page without the preview. */
  leaveHref: string;
}

export interface SiteDocumentProps {
  /** The site's own origin, e.g. `https://atelier-nord.example`. */
  origin: string;
  site: Site;
  /** The page being shown, or `null` when the address is not a page. */
  page: Page | null;
  /** The address uploaded photographs are read from. */
  mediaUrl: string;
  /** The site's stylesheet, as text. It is part of the page, so nothing waits for a second file. */
  css: string;
  /** Whether a search engine may list this site: only in production. */
  indexable: boolean;
  preview?: PreviewNotice;
  /** What the page's forms need to be sent (ADR 0045). */
  forms?: FormContext;
  /** What the page's booking blocks need (ADR 0047). */
  booking?: BookingContext;
  /** What the page's voucher shops need (ADR 0052). */
  vouchers?: VoucherShopContext;
  /** A page of the platform's own in the studio's frame, with its title. Never listed by search engines. */
  content?: {
    title: string;
    node: ReactNode;
    /** Reload the page after this many seconds: while it waits for something, without a script. */
    refreshSeconds?: number;
    /**
     * The address it reloads to, without a fragment. A reload of the same address with a
     * fragment (kept from the form that led here) is only a jump within the page, so the
     * address is named.
     */
    refreshTo?: string;
  };
}

/**
 * One whole public page, from `<html>` to `</html>`: everything a browser is
 * sent for an address of a studio's site.
 *
 * It is a plain document. It needs no script to be read, to be found or to be
 * used: links are links, the menu is a row of them, a question opens by itself.
 * The one thing on a page that does something when pressed, the video's play
 * link, brings its own few lines along (`blocks/video.tsx`).
 *
 * The studio's look and the stylesheet are written into the page, so it is
 * painted in the studio's colours with the first answer.
 */
export function SiteDocument({
  origin,
  site,
  page,
  mediaUrl,
  css,
  indexable,
  preview,
  forms,
  booking,
  vouchers,
  content,
}: SiteDocumentProps): ReactNode {
  const head = pageHead(
    origin,
    site,
    page,
    indexable && preview === undefined && content === undefined,
  );
  const showsUploads = page !== null && Object.keys(page.pictures).length > 0;
  return (
    <html lang={site.locale} data-layout={site.look.layout}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* Uploaded photographs come from another host. Saying so first lets the browser
            open that connection while it is still reading the rest. */}
        {showsUploads && <link rel="preconnect" href={new URL(mediaUrl).origin} />}
        <style dangerouslySetInnerHTML={{ __html: css }} />
        {/* Built from a fixed table of colours by the look's key, never from text a studio typed. */}
        <style dangerouslySetInnerHTML={{ __html: lookCss(site.look) }} />
        <title>{content === undefined ? head.title : `${content.title} | ${site.name}`}</title>
        {head.description !== undefined && <meta name="description" content={head.description} />}
        <meta name="robots" content={head.robots} />
        {content?.refreshSeconds !== undefined && (
          <meta
            httpEquiv="refresh"
            content={
              content.refreshTo === undefined
                ? String(content.refreshSeconds)
                : `${String(content.refreshSeconds)};url=${content.refreshTo}`
            }
          />
        )}
        {head.canonical !== undefined && <link rel="canonical" href={head.canonical} />}
        {head.languages.map((language) => (
          <link
            key={language.locale}
            rel="alternate"
            hrefLang={language.locale}
            href={language.url}
          />
        ))}
        {page !== null && head.canonical !== undefined && (
          <>
            <meta property="og:title" content={head.title} />
            {head.description !== undefined && (
              <meta property="og:description" content={head.description} />
            )}
            <meta property="og:url" content={head.canonical} />
            <meta property="og:site_name" content={site.name} />
            <meta property="og:locale" content={page.locale} />
            <meta property="og:type" content="website" />
            <meta name="twitter:card" content="summary" />
            <meta name="twitter:title" content={head.title} />
            {head.description !== undefined && (
              <meta name="twitter:description" content={head.description} />
            )}
          </>
        )}
        {/* Part of the page, so no site ever answers a request for an icon with a 404. */}
        <link rel="icon" href={siteIcon(site.name, site.look)} />
      </head>
      <body>
        {preview !== undefined && (
          // The platform speaking to the studio's own people, so in plain colours of its own
          // and not in the studio's look: nobody should take it for part of the page.
          <aside
            aria-label={preview.label}
            style={{
              background: '#14110f',
              color: '#ffffff',
              font: '500 0.875rem/1.4 system-ui, sans-serif',
              padding: '0.625rem 1rem',
              textAlign: 'center',
            }}
          >
            {preview.banner}{' '}
            <a href={preview.leaveHref} style={{ color: '#ffffff', textDecoration: 'underline' }}>
              {preview.leave}
            </a>
          </aside>
        )}
        <SitePage
          site={site}
          page={page}
          mediaUrl={mediaUrl}
          {...(forms === undefined ? {} : { forms })}
          {...(booking === undefined ? {} : { booking })}
          {...(vouchers === undefined ? {} : { vouchers })}
          {...(content === undefined ? {} : { content: content.node })}
        />
        {site.analyticsId !== null && (
          <ConsentNotice
            analyticsId={site.analyticsId}
            t={siteTranslator(site.locale)}
            privacyPath={site.legal[1]?.path}
          />
        )}
        {page !== null && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: structuredDataJson(origin, site, page, mediaUrl) }}
          />
        )}
      </body>
    </html>
  );
}
