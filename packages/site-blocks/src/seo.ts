/**
 * The files a search engine asks a site for, and the site's icon. Each one is
 * built for one studio from that studio's own host and pages, so nothing here
 * can ever name another studio (the old system's robots.txt named one studio's
 * sitemap on every studio's site).
 */
import type { SiteMapDto } from '@studio/core';
import { PALETTES, type Look } from '@studio/core/site';
import { pageUrl } from './structured-data.ts';

const escapeXml = (text: string): string =>
  text.replace(
    /[<>&'"]/g,
    (character) =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[character] ??
      character,
  );

/**
 * `robots.txt` for one site. Only a production site may be indexed: a preview
 * or a local copy tells every crawler to stay out, so it can never compete with
 * the real site in search results.
 */
export function robotsTxt(origin: string, indexable: boolean): string {
  return [
    'User-agent: *',
    indexable ? 'Allow: /' : 'Disallow: /',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

/** How many pictures the protocol lets one address list. */
export const MAX_PICTURES_PER_ADDRESS = 1000;

/**
 * `sitemap.xml` for one site: its live pages, each with its other languages
 * and with every photograph of the studio it shows.
 *
 * A photograph is named by its address and nothing else. The picture part of
 * the protocol is Google's, and it once had a caption and a title; Google took
 * both out. What a photograph shows is said where a search engine reads it: in
 * the description every picture on a page must have.
 *
 * `mediaUrl` is the address the public reads uploaded pictures from.
 */
export function sitemapXml(origin: string, map: SiteMapDto, mediaUrl: string): string {
  const urls = map.pages.map((page) => {
    // A page with translations lists every language including its own, as the protocol asks.
    const languages =
      page.alternates.length === 0
        ? []
        : [{ locale: page.locale, path: page.path }, ...page.alternates];
    return [
      '  <url>',
      `    <loc>${escapeXml(pageUrl(origin, page.path))}</loc>`,
      `    <lastmod>${escapeXml(page.updatedAt.slice(0, 10))}</lastmod>`,
      ...languages.map(
        (language) =>
          `    <xhtml:link rel="alternate" hreflang="${escapeXml(language.locale)}" href="${escapeXml(pageUrl(origin, language.path))}"/>`,
      ),
      ...page.photographs
        .slice(0, MAX_PICTURES_PER_ADDRESS)
        .map(
          (path) =>
            `    <image:image><image:loc>${escapeXml(`${mediaUrl}/${path}`)}</image:loc></image:image>`,
        ),
      '  </url>',
    ].join('\n');
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

/**
 * A small icon for the browser tab: the studio's initial on its brand colour.
 * It is part of the page (a data address), so no site ever answers a request
 * for an icon with a 404.
 */
export function siteIcon(name: string, look: Look): string {
  const { brand, onBrand } = PALETTES[look.palette].tokens;
  const initial = /[\p{L}\p{N}]/u.exec(name)?.[0]?.toUpperCase() ?? '';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="7" fill="${brand}"/>` +
    `<text x="16" y="22.5" font-family="system-ui,sans-serif" font-size="19" font-weight="700" text-anchor="middle" fill="${onBrand}">${escapeXml(initial)}</text>` +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
