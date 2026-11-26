/**
 * One whole public page as a browser is sent it: what its head says, and that
 * it is a plain document which needs no script.
 */
import type { Block } from '@studio/core/site';
import { sampleBlocks } from '@studio/core/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PLAY_SCRIPT } from './blocks/video.tsx';
import { CONSENT_SCRIPT } from './chrome/consent.tsx';
import type { Page, Site } from './chrome/header.tsx';
import { SiteDocument, type SiteDocumentProps } from './document.tsx';
import { pageHead } from './head.ts';

const ORIGIN = 'https://sample.example';
const CSS = '.sample{color:red}';

const site: Site = {
  name: 'Sample Studio (demo)',
  host: 'sample.example',
  look: { layout: 'classic', palette: 'atelier' },
  locale: 'de',
  year: 2026,
  homes: [
    { locale: 'de', path: '/' },
    { locale: 'en', path: '/en' },
  ],
  menu: [{ title: 'Preise', path: '/preise' }],
  legal: [],
  terms: null,
  analyticsId: null,
  footer: null,
};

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

const prices = pageWith([sampleBlocks.faq]);

const render = (overrides: Partial<SiteDocumentProps> = {}): string =>
  renderToStaticMarkup(
    <SiteDocument
      origin={ORIGIN}
      site={site}
      page={prices}
      mediaUrl="https://media.example/pictures"
      css={CSS}
      indexable
      {...overrides}
    />,
  );

const headOf = (html: string): string => /<head>([\s\S]*)<\/head>/.exec(html)?.[1] ?? '';
const tags = (html: string, pattern: RegExp): string[] => headOf(html).match(pattern) ?? [];

describe('what the head says about a page', () => {
  it('the title is the page’s name and the studio’s, the studio’s alone at home, or the one the studio wrote', () => {
    expect(pageHead(ORIGIN, site, prices, true).title).toBe('Preise · Sample Studio (demo)');
    expect(pageHead(ORIGIN, site, pageWith([], { path: '/', title: 'Start' }), true).title).toBe(
      'Sample Studio (demo)',
    );
    expect(pageHead(ORIGIN, site, pageWith([], { seoTitle: 'Was es kostet' }), true).title).toBe(
      'Was es kostet',
    );
    expect(headOf(render())).toContain('<title>Preise · Sample Studio (demo)</title>');
  });

  it('a page has one address, and names its languages only as real pairs, itself included', () => {
    const alone = render();
    expect(tags(alone, /<link rel="canonical"[^>]*>/g)).toEqual([
      '<link rel="canonical" href="https://sample.example/preise"/>',
    ]);
    expect(tags(alone, /<link rel="alternate"[^>]*>/g)).toEqual([]);

    const paired = render({
      page: pageWith([sampleBlocks.faq], { alternates: [{ locale: 'en', path: '/en/prices' }] }),
    });
    expect(tags(paired, /<link rel="alternate"[^>]*>/g)).toEqual([
      '<link rel="alternate" hrefLang="de" href="https://sample.example/preise"/>',
      '<link rel="alternate" hrefLang="en" href="https://sample.example/en/prices"/>',
    ]);
    // The homepage's address ends in a slash; no other does.
    expect(pageHead(ORIGIN, site, pageWith([], { path: '/' }), true).canonical).toBe(
      'https://sample.example/',
    );
  });

  it('says what a shared link shows, from the page’s own words, and writes no description for the studio', () => {
    const plain = render();
    expect(headOf(plain)).not.toContain('description');
    expect(tags(plain, /<meta (property="og:|name="twitter:)[^>]*>/g)).toEqual([
      '<meta property="og:title" content="Preise · Sample Studio (demo)"/>',
      '<meta property="og:url" content="https://sample.example/preise"/>',
      '<meta property="og:site_name" content="Sample Studio (demo)"/>',
      '<meta property="og:locale" content="de"/>',
      '<meta property="og:type" content="website"/>',
      '<meta name="twitter:card" content="summary"/>',
      '<meta name="twitter:title" content="Preise · Sample Studio (demo)"/>',
    ]);

    const described = headOf(
      render({ page: pageWith([], { seoDescription: 'Was ein Shooting kostet.' }) }),
    );
    for (const tag of [
      '<meta name="description" content="Was ein Shooting kostet."/>',
      '<meta property="og:description" content="Was ein Shooting kostet."/>',
      '<meta name="twitter:description" content="Was ein Shooting kostet."/>',
    ]) {
      expect(described).toContain(tag);
    }
  });

  it('lets a search engine in on a production site only, and never into a preview', () => {
    const robots = (html: string): string[] => tags(html, /<meta name="robots"[^>]*>/g);
    expect(robots(render())).toEqual(['<meta name="robots" content="index, follow"/>']);
    expect(robots(render({ indexable: false }))).toEqual([
      '<meta name="robots" content="noindex, nofollow"/>',
    ]);
    const preview = { label: 'Preview', banner: 'A preview.', leave: 'Leave', leaveHref: '?x=off' };
    expect(robots(render({ preview }))).toEqual([
      '<meta name="robots" content="noindex, nofollow"/>',
    ]);
  });

  it('carries the stylesheet, the studio’s look and its icon inside the page', () => {
    const head = headOf(render());
    expect(head).toContain(`<style>${CSS}</style>`);
    expect(head).toMatch(/<style>:root\{--site-ground:#F7F5F2;/);
    expect(head).toMatch(/<link rel="icon" href="data:image\/svg\+xml,/);
    // Nothing in the head is fetched: no stylesheet file, no script file, no font.
    expect(head).not.toMatch(/rel="stylesheet"|<script|rel="preload" as="(style|script|font)"/);
    expect(head).toMatch(/^<meta charSet="utf-8"\/><meta name="viewport"/);
  });

  it('opens the connection for uploaded photographs early, and only when the page shows one', () => {
    expect(headOf(render())).not.toContain('preconnect');
    const ref = 'a'.repeat(32);
    const withUpload = render({
      page: pageWith(
        [{ ...sampleBlocks['image-text'], image: { source: 'library', ref, alt: 'A window' } }],
        {
          pictures: {
            [ref]: {
              width: 2400,
              height: 1600,
              blur: 'data:image/webp;base64,UklGRg==',
              variants: [{ format: 'webp', width: 960, path: `${ref}/1/960.webp` }],
            },
          },
        },
      ),
    });
    expect(headOf(withUpload)).toContain('<link rel="preconnect" href="https://media.example"/>');
  });
});

describe('a public page is a plain document', () => {
  it('runs no script: the one it has is data for search engines', () => {
    const html = render();
    const scripts = html.match(/<script[^>]*>/g) ?? [];
    expect(scripts).toEqual(['<script type="application/ld+json">']);
    expect(html).not.toMatch(/<script[^>]* src=/);
    // Nothing reacts to a press but what the browser does by itself.
    expect(html).not.toMatch(/ on[a-z]+="/);
  });

  it('with a video, the only script that runs is the play link’s own', () => {
    const html = render({ page: pageWith([sampleBlocks.video]) });
    const running = (html.match(/<script(?: [^>]*)?>[\s\S]*?<\/script>/g) ?? []).filter(
      (script) => !script.startsWith('<script type="application/ld+json">'),
    );
    expect(running).toEqual([`<script>${PLAY_SCRIPT}</script>`]);
  });

  it('is complete: language, look, frame, content and the data for search engines', () => {
    const html = render();
    expect(html).toMatch(/^<html lang="de" data-layout="classic"><head>/);
    for (const part of ['<header', '<main id="site-main"', '<footer', 'data-block="faq"']) {
      expect(html).toContain(part);
    }
    const data = JSON.parse(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}',
    ) as { '@graph': { '@type': string }[] };
    expect(data['@graph'].map((node) => node['@type'])).toContain('FAQPage');
  });

  it('cannot be broken by what a studio typed', () => {
    const html = render({
      site: { ...site, name: 'A & B </title><script>alert(1)</script>' },
      page: pageWith([], { title: '"><img src=x onerror=alert(1)>' }),
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x');
    expect(html.match(/<script[^>]*>/g)).toEqual(['<script type="application/ld+json">']);
  });
});

describe('an address that is not a page', () => {
  const html = render({ page: null });

  it('is answered with a whole page in the studio’s frame: no script has to draw it', () => {
    expect(headOf(html)).toContain('<title>Seite nicht gefunden</title>');
    for (const part of ['<header', '<main id="site-main"', '<h1', 'href="/"', '<footer']) {
      expect(html).toContain(part);
    }
    expect(html).not.toMatch(/<script/);
  });

  it('is never listed, and claims no address and no languages', () => {
    expect(tags(html, /<meta name="robots"[^>]*>/g)).toEqual([
      '<meta name="robots" content="noindex"/>',
    ]);
    expect(headOf(html)).not.toMatch(/canonical|alternate|og:|twitter:/);
  });
});

describe('a page that waits for something', () => {
  const waiting = (refreshTo?: string): string =>
    render({
      page: null,
      content: {
        title: 'Zahlung',
        node: <p>Einen Moment.</p>,
        refreshSeconds: 3,
        ...(refreshTo === undefined ? {} : { refreshTo }),
      },
    });

  it('reloads itself without a script', () => {
    expect(headOf(waiting())).toContain('<meta http-equiv="refresh" content="3"/>');
    expect(waiting()).not.toMatch(/<script/);
  });

  it('names the address it reloads, so a fragment kept from a form cannot turn it into a jump', () => {
    expect(headOf(waiting('/_voucher/abc?paid=1'))).toContain(
      '<meta http-equiv="refresh" content="3;url=/_voucher/abc?paid=1"/>',
    );
  });
});

describe('a preview', () => {
  it('says above the page, in plain colours, that it is one, and how to leave', () => {
    const html = render({
      preview: {
        label: 'Vorschau',
        banner: 'Du siehst die Vorschau.',
        leave: 'Vorschau verlassen',
        leaveHref: '?preview=off',
      },
    });
    expect(html).toMatch(
      /<body><aside aria-label="Vorschau"[^>]*>Du siehst die Vorschau\. <a href="\?preview=off"[^>]*>Vorschau verlassen<\/a><\/aside>/,
    );
    expect(render()).not.toContain('<aside');
  });
});

describe('a blog post', () => {
  const post = (overrides: Partial<Page> = {}): Page =>
    pageWith([sampleBlocks['rich-text']], {
      kind: 'post',
      path: '/blog/abendlicht',
      title: 'Warum wir am Abend fotografieren',
      published: '2026-11-14',
      ...overrides,
    });

  it('says under its title which day it went public, in its own language', () => {
    expect(render({ page: post() })).toContain(
      '<time dateTime="2026-11-14">Veröffentlicht am 14. November 2026</time>',
    );
    const english = render({ page: post({ locale: 'en' }), site: { ...site, locale: 'en' } });
    expect(english).toContain('<time dateTime="2026-11-14">Published on November 14, 2026</time>');
  });

  it('says it above the picture when it opens with one, so the day is still near the title', () => {
    const html = render({ page: post({ blocks: [sampleBlocks.hero, sampleBlocks.faq] }) });
    expect(html.indexOf('<time')).toBeGreaterThan(-1);
    expect(html.indexOf('<time')).toBeLessThan(html.indexOf('data-block="hero"'));
  });

  it('is an article for search engines; a page that is no post says no day at all', () => {
    expect(render({ page: post() })).toContain('"@type":"BlogPosting"');
    expect(render()).not.toContain('<time');
    expect(render({ page: post({ published: null }) })).not.toContain('<time');
  });
});

describe('a list of posts', () => {
  const list = { type: 'posts', id: 'journal', heading: 'Aus dem Journal', limit: 3 } as const;
  const posts = [
    {
      title: 'Warum wir am Abend fotografieren',
      path: '/blog/abendlicht',
      published: '2026-11-14',
      description: 'Über das weiche Licht nach Sonnenuntergang.',
    },
    {
      title: 'Ein Tag im Studio',
      path: '/blog/ein-tag',
      published: '2026-11-02',
      description: null,
    },
  ];

  it('links each post by its title, with its day and, where there is one, its description', () => {
    const html = render({ page: pageWith([list], { posts }) });
    expect(html).toContain('data-block="posts"');
    expect(html).toMatch(/<h2[^>]*>Aus dem Journal<\/h2>/);
    expect(html).toMatch(
      /<h3[^>]*><a href="\/blog\/abendlicht"[^>]*>Warum wir am Abend fotografieren<\/a><\/h3>/,
    );
    expect(html).toContain('<time dateTime="2026-11-14">14. November 2026</time>');
    expect(html).toContain('Über das weiche Licht nach Sonnenuntergang.');
    // A post without a description is shown without one: nothing is written for it.
    const second = html.slice(html.indexOf('/blog/ein-tag'));
    expect(second.slice(0, second.indexOf('</article>'))).not.toMatch(/<p class="mt-3/);
  });

  it('shows no more than it asks for', () => {
    const many = Array.from({ length: 5 }, (_, index) => ({
      title: `Beitrag ${index}`,
      path: `/blog/${index}`,
      published: '2026-11-01',
      description: null,
    }));
    const html = render({ page: pageWith([list], { posts: many }) });
    expect(html.match(/<article/g)).toHaveLength(3);
  });

  it('says so in a word when there are no posts yet', () => {
    const html = render({ page: pageWith([list], { posts: [] }) });
    expect(html).toContain('Noch keine Beiträge.');
    expect(html).not.toContain('<article');
  });
});

describe('the legal pages and the consent notice', () => {
  const legal = [
    { title: 'Impressum', path: '/impressum' },
    { title: 'Datenschutzerklärung', path: '/datenschutz' },
  ];

  it('the footer links to the imprint and the privacy policy where the studio gave its profile', () => {
    const html = render({ site: { ...site, legal } });
    expect(html).toMatch(
      /<footer[\s\S]*<nav aria-label="Rechtliches"[\s\S]*href="\/impressum"[\s\S]*href="\/datenschutz"/,
    );
    expect(render()).not.toContain('aria-label="Rechtliches"');
  });

  it('a site with analytics asks first, and loads nothing before the answer', () => {
    const html = render({ site: { ...site, legal, analyticsId: 'G-TEST1234' } });
    // The notice is in the page, hidden until its script shows it; so is the way back to it.
    expect(html).toMatch(
      /<section id="site-consent" data-id="G-TEST1234" aria-label="Cookie-Hinweis" hidden=""/,
    );
    expect(html).toMatch(/<button type="button" data-consent-open="[^"]*" hidden=""/);
    expect(html).toContain('href="/datenschutz"');
    expect(html).toContain(`<script>${CONSENT_SCRIPT}</script>`);
    // Nothing is fetched from Google by the page itself: no script file, no picture, no frame.
    expect(html).not.toMatch(/(src|href)="[^"]*google/i);
    // The script loads analytics only from its "yes", and forgets them on a "no".
    expect(CONSENT_SCRIPT).toMatch(/if\(c==='granted'\)load\(\);else forget\(\)/);
    expect(CONSENT_SCRIPT).not.toMatch(/fetch|XMLHttpRequest|innerHTML|document\.write|eval/);
  });

  it('a site without analytics asks nothing and runs no script', () => {
    const html = render({ site: { ...site, legal } });
    expect(html).not.toContain('site-consent');
    expect(html.match(/<script[^>]*>/g)).toEqual(['<script type="application/ld+json">']);
  });
});
