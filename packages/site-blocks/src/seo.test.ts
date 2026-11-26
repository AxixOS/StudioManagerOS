import type { SiteMapDto } from '@studio/core';
import { describe, expect, it } from 'vitest';
import { MAX_PICTURES_PER_ADDRESS, robotsTxt, siteIcon, sitemapXml } from './seo.ts';

const ORIGIN = 'https://atelier-nord.example';
const MEDIA = 'https://media.example/pictures';

const contact: SiteMapDto['pages'][number] = {
  locale: 'de',
  path: '/kontakt',
  updatedAt: '2026-11-12T08:00:00.000Z',
  alternates: [],
  photographs: [],
};

const map: SiteMapDto = {
  host: 'atelier-nord.example',
  pages: [
    {
      locale: 'de',
      path: '/',
      updatedAt: '2026-11-14T09:00:00.000Z',
      alternates: [{ locale: 'en', path: '/en' }],
      photographs: ['p/1/window/2400.webp', 'p/1/stairs/1600.webp'],
    },
    {
      locale: 'en',
      path: '/en',
      updatedAt: '2026-11-13T18:30:00.000Z',
      alternates: [{ locale: 'de', path: '/' }],
      photographs: ['p/1/window/2400.webp'],
    },
    contact,
  ],
};

describe('robots.txt', () => {
  it('lets crawlers in on a production site and names that site’s own sitemap', () => {
    expect(robotsTxt(ORIGIN, true)).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://atelier-nord.example/sitemap.xml\n',
    );
  });

  it('keeps every crawler out of a site that is not production', () => {
    expect(robotsTxt('http://atelier-nord.localhost:3000', false)).toBe(
      'User-agent: *\nDisallow: /\n\nSitemap: http://atelier-nord.localhost:3000/sitemap.xml\n',
    );
  });
});

describe('sitemap.xml', () => {
  const xml = sitemapXml(ORIGIN, map, MEDIA);

  it('lists each live page once, with the day it last changed', () => {
    expect(xml.match(/<loc>[^<]+<\/loc>/g)).toEqual([
      '<loc>https://atelier-nord.example/</loc>',
      '<loc>https://atelier-nord.example/en</loc>',
      '<loc>https://atelier-nord.example/kontakt</loc>',
    ]);
    expect(xml).toContain('<lastmod>2026-11-14</lastmod>');
  });

  it('names every language of a translated page, itself included, on both sides', () => {
    const [german, english] = xml.split('</url>');
    for (const entry of [german, english]) {
      expect(entry).toContain('hreflang="de" href="https://atelier-nord.example/"');
      expect(entry).toContain('hreflang="en" href="https://atelier-nord.example/en"');
    }
  });

  it('says nothing about languages for a page that has only one', () => {
    const entry = xml.split('</url>')[2] ?? '';
    expect(entry).toContain('/kontakt');
    expect(entry).not.toContain('hreflang');
  });

  it('names every photograph a page shows, under that page, by its address', () => {
    const pictures = (entry = ''): string[] =>
      [...entry.matchAll(/<image:image><image:loc>([^<]+)<\/image:loc><\/image:image>/g)].map(
        (match) => match[1] ?? '',
      );
    const [german, english, third] = xml.split('</url>');
    expect(pictures(german)).toEqual([
      'https://media.example/pictures/p/1/window/2400.webp',
      'https://media.example/pictures/p/1/stairs/1600.webp',
    ]);
    // The same photograph on two pages is named under both.
    expect(pictures(english)).toEqual(['https://media.example/pictures/p/1/window/2400.webp']);
    expect(pictures(third)).toEqual([]);
  });

  it('says nothing about a photograph but where it is', () => {
    // A caption and a title were part of the protocol once. They are not read any more.
    expect(xml).not.toMatch(/image:(caption|title|license|geo_location)/);
  });

  it('names no more pictures for one address than the protocol allows', () => {
    const many = Array.from(
      { length: MAX_PICTURES_PER_ADDRESS + 5 },
      (_, index) => `p/${index}.webp`,
    );
    const crowded = sitemapXml(
      ORIGIN,
      { host: map.host, pages: [{ ...contact, photographs: many }] },
      MEDIA,
    );
    expect(crowded.match(/<image:image>/g)).toHaveLength(MAX_PICTURES_PER_ADDRESS);
    expect(crowded).toContain(`${MEDIA}/p/999.webp`);
    expect(crowded).not.toContain(`${MEDIA}/p/1000.webp`);
  });

  it('cannot be broken by an address', () => {
    const odd = sitemapXml(
      ORIGIN,
      { host: map.host, pages: [{ ...contact, photographs: ['p/a&b<c>.webp'] }] },
      MEDIA,
    );
    expect(odd).toContain('<image:loc>https://media.example/pictures/p/a&amp;b&lt;c&gt;.webp');
  });

  it('names no host but the site’s own and the one its photographs are read from', () => {
    const hosts = [...xml.matchAll(/https?:\/\/([^/"<]+)/g)].map((match) => match[1]);
    expect(new Set(hosts)).toEqual(
      new Set([
        'atelier-nord.example',
        'media.example',
        // The three vocabularies the file is written in.
        'www.sitemaps.org',
        'www.w3.org',
        'www.google.com',
      ]),
    );
  });

  it('is well-formed even for an empty site', () => {
    expect(sitemapXml(ORIGIN, { host: 'atelier-nord.example', pages: [] }, MEDIA)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
        '</urlset>\n',
    );
  });
});

describe('the icon of a site', () => {
  it('is the studio’s initial on its brand colour', () => {
    const icon = decodeURIComponent(
      siteIcon('atelier Nord (demo)', { layout: 'classic', palette: 'atelier' }),
    );
    expect(icon).toMatch(/^data:image\/svg\+xml,<svg /);
    expect(icon).toContain('fill="#A5442B"');
    expect(icon).toContain('>A</text>');
  });

  it('follows the palette', () => {
    const icon = decodeURIComponent(
      siteIcon('Harbour Light', { layout: 'editorial', palette: 'onyx' }),
    );
    expect(icon).toContain('fill="#A78BFA"');
    expect(icon).toContain('fill="#17132F"');
    expect(icon).toContain('>H</text>');
  });

  it('cannot be broken by a name', () => {
    expect(
      decodeURIComponent(siteIcon('<script>', { layout: 'classic', palette: 'mono' })),
    ).toContain('>S</text>');
    expect(decodeURIComponent(siteIcon('  ', { layout: 'classic', palette: 'mono' }))).toContain(
      '></text>',
    );
  });
});
