import { sampleBlocks, samplePage } from '@studio/core/testing';
import { describe, expect, it } from 'vitest';
import type { Page, Site } from './chrome/header.tsx';
import { pageUrl, structuredData, structuredDataJson } from './structured-data.ts';

const ORIGIN = 'https://sample.example';
const MEDIA = 'https://media.example/pictures';

const site: Site = {
  name: 'Sample Studio (demo)',
  host: 'sample.example',
  look: { layout: 'classic', palette: 'atelier' },
  locale: 'en',
  homes: [{ locale: 'en', path: '/' }],
  menu: [],
  year: 2026,
  legal: [],
  terms: null,
  analyticsId: null,
  footer: null,
};

const page = (overrides: Partial<Page> = {}): Page => ({
  locale: 'en',
  kind: 'page',
  path: '/prices',
  title: 'Prices',
  seoTitle: null,
  seoDescription: 'What a session costs.',
  blocks: samplePage.blocks,
  pictures: {},
  updatedAt: '2026-11-14T09:00:00.000Z',
  published: '2026-11-14',
  posts: [],
  trail: [{ title: 'Home', path: '/' }],
  alternates: [],
  ...overrides,
});

const typesOf = (data: Record<string, unknown>): string[] =>
  (data['@graph'] as { '@type': string }[]).map((node) => node['@type']);
const nodeOf = (data: Record<string, unknown>, type: string): Record<string, unknown>[] =>
  (data['@graph'] as Record<string, unknown>[]).filter((node) => node['@type'] === type);

describe('a page’s address', () => {
  it('is the origin with a slash for the homepage, and the origin plus the path otherwise', () => {
    expect(pageUrl(ORIGIN, '/')).toBe('https://sample.example/');
    expect(pageUrl(ORIGIN, '/en/prices')).toBe('https://sample.example/en/prices');
  });
});

describe('structured data', () => {
  it('describes the page, its place in the site, its questions and its prices', () => {
    const data = structuredData(ORIGIN, site, page());
    expect(typesOf(data)).toEqual([
      'WebPage',
      'BreadcrumbList',
      'FAQPage',
      'Service',
      'Service',
      'Service',
    ]);
    expect(nodeOf(data, 'WebPage')[0]).toMatchObject({
      '@id': 'https://sample.example/prices',
      name: 'Prices',
      description: 'What a session costs.',
      inLanguage: 'en',
      dateModified: '2026-11-14T09:00:00.000Z',
    });
  });

  it('describes the site and the studio once, on a homepage', () => {
    const home = structuredData(ORIGIN, site, page({ path: '/', trail: [], blocks: [] }));
    expect(typesOf(home)).toEqual(['WebPage', 'WebSite', 'Organization']);
    expect(nodeOf(home, 'Organization')[0]).toEqual({
      '@type': 'Organization',
      '@id': 'https://sample.example/#organization',
      name: 'Sample Studio (demo)',
      url: 'https://sample.example/',
    });
  });

  it('lists the way from the homepage to the page', () => {
    const data = structuredData(ORIGIN, site, page());
    expect(nodeOf(data, 'BreadcrumbList')[0]?.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://sample.example/' },
      { '@type': 'ListItem', position: 2, name: 'Prices', item: 'https://sample.example/prices' },
    ]);
  });

  it('gives each question the answer a visitor reads', () => {
    const data = structuredData(ORIGIN, site, page({ blocks: [sampleBlocks.faq] }));
    expect(nodeOf(data, 'FAQPage')[0]?.mainEntity).toEqual([
      {
        '@type': 'Question',
        name: 'How long is a session?',
        acceptedAnswer: { '@type': 'Answer', text: 'About an hour.' },
      },
      {
        '@type': 'Question',
        name: 'When do we get the photographs?',
        acceptedAnswer: { '@type': 'Answer', text: 'Within two weeks.' },
      },
    ]);
  });

  it('states a price only where the studio stated one', () => {
    const data = structuredData(ORIGIN, site, page({ blocks: [sampleBlocks['price-list']] }));
    const [fixed, from, onRequest] = nodeOf(data, 'Service');
    expect(fixed).toMatchObject({
      name: 'Family session',
      description: 'One hour, twenty edited photographs.',
      offers: { '@type': 'Offer', price: '290.00', priceCurrency: 'EUR' },
    });
    expect(from?.offers).toEqual({
      '@type': 'AggregateOffer',
      lowPrice: '1890.00',
      priceCurrency: 'EUR',
    });
    expect(onRequest).not.toHaveProperty('offers');
  });

  it('never marks up a rating or a review, whatever the page shows', () => {
    const json = structuredDataJson(ORIGIN, site, page(), MEDIA);
    expect(json).not.toMatch(/Review|AggregateRating|ratingValue/);
  });

  it('says nothing it has no data for', () => {
    const bare = structuredData(
      ORIGIN,
      site,
      page({ seoDescription: null, blocks: [sampleBlocks.portfolio], trail: [] }),
    );
    expect(typesOf(bare)).toEqual(['WebPage']);
    expect(nodeOf(bare, 'WebPage')[0]).not.toHaveProperty('description');
  });

  it('cannot close the script element it is written into', () => {
    const json = structuredDataJson(
      ORIGIN,
      site,
      page({ title: '</script><script>alert(1)' }),
      MEDIA,
    );
    expect(json).not.toContain('</script>');
    expect(json).toContain('\\u003c/script>');
    expect((JSON.parse(json) as { '@graph': { name: string }[] })['@graph'][0]?.name).toBe(
      '</script><script>alert(1)',
    );
  });
});

describe('a blog post', () => {
  const REF = 'c'.repeat(32);
  const post = (overrides: Partial<Page> = {}): Page =>
    page({
      kind: 'post',
      path: '/blog/why-dusk',
      title: 'Why we photograph at dusk',
      seoDescription: null,
      published: '2026-11-14',
      updatedAt: '2026-11-16T08:30:00.000Z',
      trail: [{ title: 'Home', path: '/' }],
      blocks: [
        { ...sampleBlocks['image-text'], image: { source: 'library', ref: REF, alt: 'A quay' } },
        sampleBlocks.portfolio,
      ],
      pictures: {
        [REF]: {
          width: 2400,
          height: 1600,
          blur: 'data:image/webp;base64,UklGRg==',
          variants: [
            { format: 'avif', width: 2400, path: `${REF}/1/2400.avif` },
            { format: 'webp', width: 960, path: `${REF}/1/960.webp` },
            { format: 'webp', width: 2400, path: `${REF}/1/2400.webp` },
          ],
        },
      },
      ...overrides,
    });

  it('is an article by the studio, with the day it went public and the day it last changed', () => {
    const data = structuredData(ORIGIN, site, post(), MEDIA);
    expect(typesOf(data)).toContain('BlogPosting');
    expect(nodeOf(data, 'BlogPosting')[0]).toMatchObject({
      '@id': 'https://sample.example/blog/why-dusk#article',
      headline: 'Why we photograph at dusk',
      url: 'https://sample.example/blog/why-dusk',
      mainEntityOfPage: { '@id': 'https://sample.example/blog/why-dusk' },
      inLanguage: 'en',
      datePublished: '2026-11-14',
      dateModified: '2026-11-16T08:30:00.000Z',
      author: { '@id': 'https://sample.example/#organization' },
      publisher: { '@id': 'https://sample.example/#organization' },
    });
  });

  it('names its pictures by whole addresses, an uploaded photograph by its largest size', () => {
    const [node] = nodeOf(structuredData(ORIGIN, site, post(), MEDIA), 'BlogPosting');
    const images = node?.image as string[];
    expect(images[0]).toBe('https://media.example/pictures/' + REF + '/1/2400.webp');
    expect(
      images.slice(1).every((address) => address.startsWith('https://sample.example/demo-media/')),
    ).toBe(true);
    expect(new Set(images).size).toBe(images.length);
  });

  it('says no more than it knows', () => {
    const bare = nodeOf(
      structuredData(ORIGIN, site, post({ blocks: [sampleBlocks.faq] }), MEDIA),
      'BlogPosting',
    )[0];
    expect(bare).not.toHaveProperty('image');
    expect(bare).not.toHaveProperty('description');
    // Without the address photographs are read from, an uploaded one is not named at all.
    const blind = nodeOf(structuredData(ORIGIN, site, post()), 'BlogPosting')[0];
    expect(JSON.stringify(blind)).not.toContain(REF);
  });

  it('only a post is an article, and only once it was public', () => {
    expect(typesOf(structuredData(ORIGIN, site, page(), MEDIA))).not.toContain('BlogPosting');
    expect(typesOf(structuredData(ORIGIN, site, post({ published: null }), MEDIA))).not.toContain(
      'BlogPosting',
    );
  });
});
