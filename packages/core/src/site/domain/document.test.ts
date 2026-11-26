import { describe, expect, it } from 'vitest';
import { sampleBlocks, samplePage } from '../../testing/sample-blocks.ts';
import { BLOCK_TYPES, blockSchema, type Block } from './blocks.ts';
import {
  isInSeason,
  localDate,
  MAX_BLOCKS,
  pageDocumentSchema,
  PAGE_SCHEMA_VERSION,
  readPageBlocks,
} from './document.ts';
import { plainText, richTextSchema } from './rich-text.ts';

const codesOf = (value: unknown): string[] => {
  const parsed = pageDocumentSchema.safeParse(value);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
};
const refuses = (block: unknown): boolean => !blockSchema.safeParse(block).success;

describe('the block vocabulary', () => {
  it('has fifteen kinds of block, and a sample of each', () => {
    expect(BLOCK_TYPES).toHaveLength(15);
    expect(Object.keys(sampleBlocks).sort()).toEqual([...BLOCK_TYPES].sort());
  });

  it.each(BLOCK_TYPES)('a %s block is accepted as written', (type) => {
    expect(blockSchema.parse(sampleBlocks[type])).toEqual(sampleBlocks[type]);
  });

  it.each(BLOCK_TYPES)('a %s block with a key nobody defined is refused', (type) => {
    expect(refuses({ ...sampleBlocks[type], onclick: 'alert(1)' })).toBe(true);
  });

  it('a kind of block nobody defined is refused', () => {
    expect(refuses({ type: 'custom-html', id: 'x', html: '<script>1</script>' })).toBe(true);
  });

  it('money is whole minor units with a currency, never a decimal', () => {
    const [group] = sampleBlocks['price-list'].groups;
    const withPrice = (pricing: unknown): unknown => ({
      ...sampleBlocks['price-list'],
      groups: [{ ...group, items: [{ name: 'Session', pricing }] }],
    });
    expect(refuses(withPrice({ kind: 'fixed', amountMinor: 289.99, currency: 'EUR' }))).toBe(true);
    expect(refuses(withPrice({ kind: 'fixed', amountMinor: -1, currency: 'EUR' }))).toBe(true);
    expect(refuses(withPrice({ kind: 'fixed', amountMinor: 28900 }))).toBe(true);
    expect(refuses(withPrice({ kind: 'fixed', amountMinor: 28900, currency: 'EURO' }))).toBe(true);
    expect(refuses(withPrice({ kind: 'on-request', amountMinor: 1, currency: 'EUR' }))).toBe(true);
    expect(refuses(withPrice({ kind: 'from', amountMinor: 28900, currency: 'EUR' }))).toBe(false);
  });

  it('a review without a rating stays without one: nothing fills in five stars', () => {
    const parsed = blockSchema.parse(sampleBlocks.reviews);
    expect(parsed.type === 'reviews' && parsed.items[1]).toEqual({
      quote: 'Patient and kind.',
      author: 'Another Client (demo)',
      source: 'direct',
    });
    const [first] = sampleBlocks.reviews.items;
    expect(refuses({ ...sampleBlocks.reviews, items: [{ ...first, rating: 6 }] })).toBe(true);
    expect(refuses({ ...sampleBlocks.reviews, items: [{ ...first, rating: 4.5 }] })).toBe(true);
    expect(refuses({ ...sampleBlocks.reviews, items: [{ ...first, author: ' ' }] })).toBe(true);
  });

  it('a picture needs words that describe it', () => {
    expect(refuses({ ...sampleBlocks.hero, image: { source: 'demo', name: 'dunes-wide' } })).toBe(
      true,
    );
    expect(
      refuses({ ...sampleBlocks.hero, image: { source: 'demo', name: 'dunes-wide', alt: ' ' } }),
    ).toBe(true);
    expect(
      refuses({
        ...sampleBlocks.hero,
        image: { source: 'url', src: 'https://example.com/a.jpg', alt: 'x' },
      }),
    ).toBe(true);
  });

  it('a button cannot run a script or leave by plain http', () => {
    const withAction = (href: string): unknown => ({
      ...sampleBlocks.cta,
      action: { label: 'Go', href },
    });
    expect(refuses(withAction('javascript:alert(1)'))).toBe(true);
    expect(refuses(withAction('http://example.com'))).toBe(true);
    expect(refuses(withAction('/prices#faq'))).toBe(false);
  });

  it('a video is named by the id its host gave it', () => {
    expect(refuses({ ...sampleBlocks.video, videoId: 'https://youtu.be/aqz-KE-bpKQ' })).toBe(true);
    expect(refuses({ ...sampleBlocks.video, provider: 'vimeo' })).toBe(true);
    expect(refuses({ ...sampleBlocks.video, provider: 'vimeo', videoId: '76979871' })).toBe(false);
  });

  it('a seasonal call to action cannot end before it starts', () => {
    const season = { showFrom: '2026-11-20', showUntil: '2026-12-24' };
    expect(refuses({ ...sampleBlocks.cta, ...season })).toBe(false);
    expect(
      refuses({ ...sampleBlocks.cta, showFrom: season.showUntil, showUntil: season.showFrom }),
    ).toBe(true);
    expect(refuses({ ...sampleBlocks.cta, showFrom: '24.12.2026' })).toBe(true);
  });
});

describe('formatted text', () => {
  it('is a tree of known parts, so pasted HTML is only ever text', () => {
    const pasted = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '<script>alert(1)</script>' }] },
      ],
    };
    expect(plainText(richTextSchema.parse(pasted))).toBe('<script>alert(1)</script>');
  });

  it.each([
    ['a top-level heading', { type: 'heading', attrs: { level: 1 }, content: [] }],
    ['an embedded picture', { type: 'image', attrs: { src: 'https://example.com/a.jpg' } }],
    ['raw HTML', { type: 'html', html: '<b>x</b>' }],
    ['an empty paragraph', { type: 'paragraph', content: [] }],
    [
      'a link that runs a script',
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'x',
            marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
          },
        ],
      },
    ],
    [
      'a style nobody defined',
      { type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'color' }] }] },
    ],
  ])('refuses %s', (_what, node) => {
    expect(richTextSchema.safeParse({ type: 'doc', content: [node] }).success).toBe(false);
  });

  it('reads as plain words, one line per paragraph or list item', () => {
    expect(plainText(sampleBlocks['rich-text'].body)).toBe(
      'About us\nWe work slowly and read the light.\nOne\nTwo',
    );
  });
});

describe('a page', () => {
  it('with one block of every kind is accepted', () => {
    expect(codesOf(samplePage)).toEqual([]);
  });

  it('needs a title', () => {
    expect(codesOf({ ...samplePage, title: '  ' })).toEqual(['title_missing']);
  });

  it('cannot use the same block id twice', () => {
    const twice: Block[] = [sampleBlocks.faq, { ...sampleBlocks.cta, id: sampleBlocks.faq.id }];
    expect(codesOf({ ...samplePage, blocks: twice })).toEqual(['block_id_repeated']);
  });

  it('opens with its hero or has none: a page has one top heading', () => {
    expect(codesOf({ ...samplePage, blocks: [sampleBlocks.faq, sampleBlocks.hero] })).toEqual([
      'hero_not_first',
    ]);
    expect(codesOf({ ...samplePage, blocks: [sampleBlocks.faq] })).toEqual([]);
  });

  it('has a limit on its length', () => {
    const many = Array.from({ length: MAX_BLOCKS + 1 }, (_, index) => ({
      ...sampleBlocks.faq,
      id: `faq-${index}`,
    }));
    expect(codesOf({ ...samplePage, blocks: many })).toEqual(['too_many_blocks']);
  });

  it('refuses a key nobody defined', () => {
    expect(pageDocumentSchema.safeParse({ ...samplePage, script: 'x' }).success).toBe(false);
  });

  it('stored content is read back only in an edition this code knows', () => {
    const stored = { schemaVersion: PAGE_SCHEMA_VERSION, blocks: [sampleBlocks.faq] };
    expect(readPageBlocks(stored)).toEqual([sampleBlocks.faq]);
    expect(() => readPageBlocks({ ...stored, schemaVersion: 2 })).toThrow(/edition 2/);
    expect(() => readPageBlocks({ ...stored, blocks: [{ type: 'unknown' }] })).toThrow();
  });
});

describe('a seasonal block', () => {
  const season: Block = { ...sampleBlocks.cta, showFrom: '2026-11-20', showUntil: '2026-12-24' };

  it('is shown on its first and its last day, and not outside them', () => {
    expect(isInSeason(season, '2026-11-19')).toBe(false);
    expect(isInSeason(season, '2026-11-20')).toBe(true);
    expect(isInSeason(season, '2026-12-24')).toBe(true);
    expect(isInSeason(season, '2026-12-25')).toBe(false);
  });

  it('every other block is always in season', () => {
    expect(isInSeason(sampleBlocks.cta, '1999-01-01')).toBe(true);
    expect(isInSeason(sampleBlocks.faq, '2026-12-25')).toBe(true);
  });

  it('the day is the studio’s, not the server’s', () => {
    const lateEvening = new Date('2026-12-24T23:30:00Z');
    expect(localDate(lateEvening, 'UTC')).toBe('2026-12-24');
    expect(localDate(lateEvening, 'Europe/Vienna')).toBe('2026-12-25');
    expect(localDate(lateEvening, 'America/New_York')).toBe('2026-12-24');
  });
});
