import { BLOCK_TYPES, PALETTE_NAMES, type Block } from '@studio/core/site';
import { sampleBlocks, samplePage } from '@studio/core/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PLAY_SCRIPT } from './blocks/video.tsx';
import { SitePage } from './chrome/frame.tsx';
import type { Page, Site } from './chrome/header.tsx';
import { lookCss } from './theme.ts';
import type { SiteLocale } from './translator.ts';

const site: Site = {
  name: 'Sample Studio (demo)',
  host: 'sample.localhost',
  look: { layout: 'classic', palette: 'atelier' },
  locale: 'de',
  year: 2026,
  homes: [
    { locale: 'de', path: '/' },
    { locale: 'en', path: '/en' },
  ],
  menu: [
    { title: 'Preise', path: '/preise' },
    { title: 'Kontakt', path: '/kontakt' },
  ],
  legal: [],
  terms: null,
  analyticsId: null,
  footer: null,
};

/** Where uploaded photographs are read from, in these tests. */
const MEDIA_URL = 'https://media.example';

const pageWith = (blocks: Block[], overrides: Partial<Page> = {}): Page => ({
  locale: 'de',
  kind: 'page',
  path: '/preise',
  title: 'Preise',
  seoTitle: null,
  seoDescription: null,
  blocks,
  pictures: {},
  updatedAt: '2026-11-14T09:00:00.000Z',
  published: '2026-11-14',
  posts: [],
  trail: [{ title: 'Startseite', path: '/' }],
  alternates: [],
  ...overrides,
});

const render = (page: Page | null, locale: SiteLocale = page?.locale ?? 'de'): string =>
  renderToStaticMarkup(<SitePage site={{ ...site, locale }} page={page} mediaUrl={MEDIA_URL} />);

const count = (html: string, pattern: RegExp): number => html.match(pattern)?.length ?? 0;

describe('a page with one block of every kind', () => {
  const html = render(pageWith(samplePage.blocks));

  it('draws every block, in order, each under its own id', () => {
    const drawn = [...html.matchAll(/data-block="([a-z-]+)"/g)].map((match) => match[1]);
    expect(drawn).toEqual([...BLOCK_TYPES]);
    for (const block of samplePage.blocks) expect(html).toContain(`id="${block.id}"`);
  });

  it('has exactly one top heading: the hero’s', () => {
    expect(count(html, /<h1[ >]/g)).toBe(1);
    expect(html).toMatch(/<h1[^>]*>Photographs that feel like you<\/h1>/);
  });

  it('gives every picture its words and its size, so nothing jumps and nothing is silent', () => {
    const pictures = html.match(/<img [^>]*>/g) ?? [];
    expect(pictures).toHaveLength(7);
    for (const picture of pictures) {
      expect(picture).toMatch(/ alt="[^"]+"/);
      expect(picture).toMatch(/ width="\d+"/);
      expect(picture).toMatch(/ height="\d+"/);
      // A class that resets the shape to "automatic" would undo what width and height reserve.
      expect(picture).not.toMatch(/aspect-auto/);
    }
  });

  it('loads the picture at the top first and every other one when it is needed', () => {
    expect(count(html, /<img [^>]*fetchPriority="high"/g)).toBe(1);
    expect(count(html, /loading="eager"/g)).toBe(1);
    expect(html).toMatch(/<img [^>]*src="\/demo-media\/dunes-wide\.svg"[^>]*loading="eager"/);
    // React also tells the browser about that one picture before it reaches the image tag.
    expect(html).toMatch(/^<link rel="preload" as="image" href="\/demo-media\/dunes-wide\.svg"/);
  });

  it('whichever block opens a page loads its first pictures at once, not when scrolled to', () => {
    // A page that opens with its portfolio instead of a hero: the top pictures are on screen at once.
    const opening = render(pageWith([sampleBlocks.portfolio, sampleBlocks.services]));
    const pictures = opening.match(/<img [^>]*>/g) ?? [];
    expect(pictures.map((picture) => /loading="(\w+)"/.exec(picture)?.[1])).toEqual([
      'eager',
      'eager',
      'eager',
      // The services block is further down: its picture waits.
      'lazy',
    ]);
    expect(pictures.filter((picture) => picture.includes('fetchPriority="high"'))).toHaveLength(1);
    expect(pictures[0]).toContain('fetchPriority="high"');
  });

  it('writes prices the way the page’s language does, and words where there is no price', () => {
    // German puts the sign after the amount, with a space that does not break.
    expect(html).toMatch(/>290\s€</);
    expect(html).toMatch(/>ab 1\.890\s€</);
    expect(html).toContain('Preis auf Anfrage');
    const english = render(pageWith(samplePage.blocks, { locale: 'en' }));
    expect(english).toContain('€290');
    expect(english).toContain('from €1,890');
    expect(english).toContain('Price on request');
  });

  it('shows stars only for a review that has a rating', () => {
    expect(count(html, /role="img"/g)).toBe(1);
    expect(html).toContain('aria-label="5 von 5 Sternen"');
    expect(html).toContain('Another Client (demo)');
    expect(html).toContain('Google-Bewertung');
    expect(html).toContain('Direkt an das Studio');
  });

  it('contacts no video host until the visitor presses play', () => {
    expect(html).not.toMatch(/<iframe/);
    // The host is named once, as the address the play link leads to. Nothing on the page
    // is fetched from it: no picture, no script, no frame.
    expect(html.match(/youtube|vimeo\.com/g)).toHaveLength(1);
    expect(html).toMatch(
      /<a href="https:\/\/www\.youtube-nocookie\.com\/embed\/aqz-KE-bpKQ\?autoplay=1&amp;rel=0" aria-label="Video abspielen: Sample film"/,
    );
    expect(html).not.toMatch(/(src|srcset|data-src)="[^"]*(youtube|vimeo)/i);
    expect(html).toContain('Beim Abspielen wird das Video von YouTube geladen.');
  });

  it('the play link works without any script, and brings along the only script a page has', () => {
    // A link: without the script it leads to the player on a page of its own.
    expect(html).toMatch(/<a href="https:\/\/www\.youtube-nocookie\.com[^>]* data-play="[^"]+"/);
    const scripts = html.match(/<script[^>]*>[\s\S]*?<\/script>/g) ?? [];
    expect(scripts).toEqual([`<script>${PLAY_SCRIPT}</script>`]);
    // It fetches nothing by itself and writes no markup from text: it makes one frame, on a press.
    expect(PLAY_SCRIPT).not.toMatch(/fetch|XMLHttpRequest|innerHTML|document\.write|eval|import\(/);
    expect(PLAY_SCRIPT).toContain("addEventListener('click'");
  });

  it('keeps the answers to its questions in the page, inside elements that open by themselves', () => {
    expect(count(html, /<details/g)).toBe(2);
    expect(html).toContain('About an hour.');
  });

  it('prices are a table whose rows name their service', () => {
    expect(html).toMatch(/<th scope="row"[^>]*>Family session/);
    expect(html).toMatch(/<th scope="col">Leistung<\/th><th scope="col">Preis<\/th>/);
  });
});

describe('a service that is named and nothing more', () => {
  it('stands by its name: no empty line and no sentence nobody wrote', () => {
    const html = render(
      pageWith([
        {
          type: 'services',
          id: 'leistungen',
          heading: 'Leistungen',
          items: [
            { title: 'Familienshooting', text: 'Eine Stunde im Studio.' },
            { title: 'Business-Porträt' },
          ],
        },
      ]),
    );
    expect(html).toMatch(/<h3[^>]*>Business-Porträt<\/h3><\/div>/);
    // One service has words, so one paragraph is drawn in the block.
    const block = /data-block="services"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
    expect(count(block, /<p[ >]/g)).toBe(1);
    expect(block).toContain('Eine Stunde im Studio.');
  });
});

describe('what a studio types', () => {
  it('is text and never markup', () => {
    const hostile: Block = {
      ...sampleBlocks.cta,
      heading: '<img src=x onerror=alert(1)>',
      text: '"><script>alert(1)</script>',
    };
    const html = render(pageWith([hostile]));
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('the frame around a page', () => {
  it('starts with a way past the header', () => {
    const html = render(pageWith([sampleBlocks.faq]));
    expect(html).toMatch(/^<a href="#site-main"[^>]*>Zum Inhalt springen<\/a><header/);
    expect(html).toContain('<main id="site-main">');
  });

  it('uses the page’s title as the top heading when no hero gives one', () => {
    const html = render(pageWith([sampleBlocks.faq]));
    expect(count(html, /<h1[ >]/g)).toBe(1);
    expect(html).toMatch(/<h1[^>]*>Preise<\/h1>/);
  });

  it('marks the current page in the menu', () => {
    const html = render(pageWith([sampleBlocks.faq]));
    expect(html).toMatch(/<a href="\/preise"[^>]*aria-current="page"[^>]*>Preise<\/a>/);
    expect(html).not.toMatch(/<a href="\/kontakt"[^>]*aria-current/);
  });

  it('links to the page’s own translation, or to the other language’s homepage if there is none', () => {
    const translated = render(
      pageWith([sampleBlocks.faq], { alternates: [{ locale: 'en', path: '/en/prices' }] }),
    );
    expect(translated).toMatch(/<a href="\/en\/prices" lang="en" hrefLang="en"[^>]*>English<\/a>/);
    const alone = render(pageWith([sampleBlocks.faq]));
    expect(alone).toMatch(/<a href="\/en" lang="en" hrefLang="en"[^>]*>English<\/a>/);
  });

  it('shows the way back from the second level down', () => {
    const top = render(pageWith([sampleBlocks.faq]));
    expect(top).not.toContain('Navigationspfad');
    const nested = render(
      pageWith([sampleBlocks.faq], {
        path: '/fotoshootings/business',
        title: 'Business',
        trail: [
          { title: 'Startseite', path: '/' },
          { title: 'Fotoshootings', path: '/fotoshootings' },
        ],
      }),
    );
    expect(nested).toContain('aria-label="Navigationspfad"');
    expect(nested).toMatch(/<li aria-current="page"[^>]*>Business<\/li>/);
  });

  it('says who the site belongs to, and the year', () => {
    expect(render(pageWith([sampleBlocks.faq]))).toContain('© 2026 Sample Studio (demo)');
  });

  it('answers an address that is not a page in the site’s own frame and language', () => {
    const html = render(null, 'en');
    expect(html).toContain('This page does not exist');
    expect(html).toMatch(/<a href="\/en"[^>]*>To the homepage<\/a>/);
    // The menu and the way to the other language are still there.
    expect(html).toMatch(/<a href="\/preise"[^>]*>Preise<\/a>/);
    expect(html).toMatch(/<a href="\/" lang="de" hrefLang="de"[^>]*>Deutsch<\/a>/);
    expect(count(html, /<h1[ >]/g)).toBe(1);
  });
});

describe('a look as CSS', () => {
  it('sets every colour, the radius, the typefaces and the colour scheme', () => {
    const css = lookCss({ layout: 'classic', palette: 'atelier' });
    expect(css).toContain('--site-brand:#A5442B');
    expect(css).toContain('--site-radius:0.625rem');
    expect(css).toContain('color-scheme:light');
    expect(count(css, /--site-[a-z-]+:/g)).toBe(14);
  });

  it('tells the browser when the look is dark', () => {
    expect(lookCss({ layout: 'editorial', palette: 'onyx' })).toContain('color-scheme:dark');
  });

  it.each(PALETTE_NAMES)('%s is one rule that cannot escape its style element', (palette) => {
    const css = lookCss({ layout: 'classic', palette });
    expect(css).toMatch(/^:root\{[-a-zA-Z0-9:#;,.' ]+\}$/);
  });

  it('gives serif headings to the palettes that ask for them', () => {
    expect(lookCss({ layout: 'classic', palette: 'executive' })).toMatch(
      /--site-font-heading:'Iowan Old Style'/,
    );
    expect(lookCss({ layout: 'classic', palette: 'noir' })).toMatch(
      /--site-font-heading:system-ui/,
    );
  });
});
