/**
 * A photograph the studio uploaded, as the public page draws it: two formats,
 * several sizes, its shape stated, a blurred stand-in, and never a hole where
 * a photograph has gone missing.
 */
import type { Block, Image, Picture as PictureFacts } from '@studio/core/site';
import { sampleBlocks } from '@studio/core/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SitePage } from './chrome/frame.tsx';
import type { Page, Site } from './chrome/header.tsx';

const MEDIA_URL = 'https://media.example';
const WINDOW = 'a'.repeat(32);
const STAIRS = 'b'.repeat(32);
const GONE = 'c'.repeat(32);
const BLUR = 'data:image/webp;base64,UklGRiIAAABXRUJQ';

const picture = (ref: string, width: number, height: number): PictureFacts => ({
  width,
  height,
  blur: BLUR,
  variants: [
    { format: 'webp', width: 1600, path: `${ref}/1/1600.webp` },
    { format: 'avif', width: 480, path: `${ref}/1/480.avif` },
    { format: 'webp', width: 480, path: `${ref}/1/480.webp` },
    { format: 'avif', width: 960, path: `${ref}/1/960.avif` },
    { format: 'webp', width: 960, path: `${ref}/1/960.webp` },
    { format: 'avif', width: 1600, path: `${ref}/1/1600.avif` },
  ],
});

const pictures = {
  [WINDOW]: picture(WINDOW, 3000, 2000),
  [STAIRS]: picture(STAIRS, 2000, 3000),
};

const fromLibrary = (ref: string, alt: string): Image => ({ source: 'library', ref, alt });

const site: Site = {
  name: 'Sample Studio (demo)',
  host: 'sample.localhost',
  look: { layout: 'classic', palette: 'atelier' },
  locale: 'en',
  year: 2026,
  homes: [{ locale: 'en', path: '/' }],
  menu: [],
  legal: [],
  terms: null,
  analyticsId: null,
  footer: null,
};

const render = (blocks: Block[]): string => {
  const page: Page = {
    locale: 'en',
    kind: 'page',
    path: '/work',
    title: 'Work',
    seoTitle: null,
    seoDescription: null,
    blocks,
    pictures,
    updatedAt: '2026-11-14T09:00:00.000Z',
    published: '2026-11-14',
    posts: [],
    trail: [],
    alternates: [],
  };
  return renderToStaticMarkup(<SitePage site={site} page={page} mediaUrl={MEDIA_URL} />);
};

const gallery = (images: Image[]): Block => ({ type: 'portfolio', id: 'work', images });

describe('a photograph from the library', () => {
  const html = render([gallery([fromLibrary(WINDOW, 'Light through a north window')])]);

  it('is offered as AVIF first and WebP second, each in every size that was made', () => {
    const sources = [...html.matchAll(/<source type="([^"]+)" srcSet="([^"]+)"/g)];
    expect(sources.map((match) => match[1])).toEqual(['image/avif', 'image/webp']);
    expect(sources[0]?.[2]).toBe(
      [480, 960, 1600]
        .map((width) => `${MEDIA_URL}/${WINDOW}/1/${width}.avif ${width}w`)
        .join(', '),
    );
    expect(sources[1]?.[2]).toContain(`${MEDIA_URL}/${WINDOW}/1/1600.webp 1600w`);
  });

  it('tells the browser how wide it will be drawn, so the smallest sharp size is fetched', () => {
    expect(html).toMatch(/<source type="image\/avif"[^>]*sizes="\(min-width: 44rem\) 33vw, 50vw"/);
  });

  it('states its shape and says in words what it shows', () => {
    const img = /<img[^>]*>/.exec(html)?.[0] ?? '';
    expect(img).toContain('alt="Light through a north window"');
    expect(img).toContain('width="3000"');
    expect(img).toContain('height="2000"');
    // The size every browser can read, for one that reads neither list.
    expect(img).toContain(`src="${MEDIA_URL}/${WINDOW}/1/960.webp"`);
  });

  it('shows a blurred copy in its place until it has arrived', () => {
    const img = /<img[^>]*>/.exec(html)?.[0] ?? '';
    expect(img).toContain(`background-image:url(&quot;${BLUR}&quot;)`);
    expect(img).toContain('background-size:cover');
  });

  it('is fetched first when it opens the page, and the page does not also fetch the fallback', () => {
    expect(html).toMatch(/<img[^>]*fetchPriority="high"/i);
    // A second request for the same picture in another format would slow the page down.
    expect(html).not.toContain('rel="preload"');
  });

  it('carries nothing but its public name: no id, no file name, nothing of the original', () => {
    expect(html).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/);
    expect(html).not.toContain('original');
    expect(html).not.toContain('studios/');
  });
});

describe('a gallery of photographs', () => {
  it('keeps each one’s own shape: a landscape and a portrait take different heights', () => {
    const html = render([
      gallery([fromLibrary(WINDOW, 'A window'), fromLibrary(STAIRS, 'A staircase')]),
    ]);
    const spans = [...html.matchAll(/--span-a:(\d+)/g)].map((match) => Number(match[1]));
    expect(spans).toHaveLength(2);
    // The portrait (2:3) is more than twice as tall as the landscape (3:2) at the same width.
    expect((spans[1] ?? 0) / (spans[0] ?? 1)).toBeGreaterThan(2);
  });

  it('leaves out a photograph that has left the library, and closes the gap', () => {
    const html = render([
      gallery([
        fromLibrary(WINDOW, 'A window'),
        fromLibrary(GONE, 'A photograph that is gone'),
        fromLibrary(STAIRS, 'A staircase'),
      ]),
    ]);
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html).not.toContain('A photograph that is gone');
    expect(html).not.toContain(GONE);
    // The two that remain open the two columns, side by side.
    expect([...html.matchAll(/--col-a:(\d)/g)].map((match) => match[1])).toEqual(['1', '2']);
  });

  it('mixes with the drawn demo pictures, which need no formats and no stand-in', () => {
    const html = render([
      gallery([
        { source: 'demo', name: 'sun-square', alt: 'A low sun' },
        fromLibrary(WINDOW, 'A window'),
      ]),
    ]);
    expect(html.match(/<picture/g)).toHaveLength(1);
    expect(html).toContain('src="/demo-media/sun-square.svg"');
  });
});

describe('the other places a photograph can be', () => {
  it('opens a page as its hero, across the full width', () => {
    const html = render([
      {
        type: 'hero',
        id: 'top',
        heading: 'Portraits',
        actions: [],
        image: fromLibrary(WINDOW, 'A window'),
      },
    ]);
    expect(html).toMatch(/<source type="image\/avif"[^>]*sizes="100vw"/);
    expect(html).toMatch(/<img[^>]*fetchPriority="high"/i);
  });

  it('stands behind a video’s play link, and nothing is fetched from the video’s host', () => {
    const html = render([
      {
        type: 'video',
        id: 'film',
        provider: 'vimeo',
        videoId: '123456789',
        title: 'A day in the studio',
        poster: fromLibrary(STAIRS, 'A staircase'),
      },
    ]);
    expect(html).toMatch(
      /<a href="https:\/\/player\.vimeo\.com\/video\/123456789\?autoplay=1&amp;dnt=1" aria-label="Play video: A day in the studio"/,
    );
    expect(html).toContain(`${MEDIA_URL}/${STAIRS}/1/960.avif 960w`);
    // The host is named once, as where the link leads. The picture is the studio's own.
    expect(html.match(/vimeo\.com/g)).toHaveLength(1);
  });

  it('stays beside its text: its formats take no place of their own in the layout', () => {
    // The wrapper around a photograph is laid out as if it were not there. An
    // empty `<source>` would then be given a cell of the block's grid, and the
    // photograph would drop below its text.
    const html = render([
      { ...sampleBlocks['image-text'], image: fromLibrary(WINDOW, 'A window') },
    ]);
    expect(html).toContain('<picture class="contents">');
    const formats = html.match(/<source[^>]*>/g) ?? [];
    expect(formats).toHaveLength(2);
    for (const format of formats) expect(format).toContain('class="hidden"');
  });

  it('leaves a hero without its photograph rather than drawing a broken one', () => {
    const html = render([
      {
        type: 'hero',
        id: 'top',
        heading: 'Portraits',
        actions: [],
        image: fromLibrary(GONE, 'Gone'),
      },
    ]);
    expect(html).toContain('Portraits');
    expect(html).not.toContain('<img');
  });
});
