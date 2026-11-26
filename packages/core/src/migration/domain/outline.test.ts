import { describe, expect, it } from 'vitest';
import { pageDocumentSchema } from '../../site/domain/document.ts';
import {
  blocksFromOutline,
  docFromOutline,
  outlineWords,
  type Line,
  type Span,
} from './outline.ts';
import { documentOf, standInReviews, type PackPage } from './pack.ts';

const p = (text: string, extra: Partial<Span> = {}): Line => ({
  kind: 'p',
  spans: [{ text, ...extra }],
});
const h = (kind: 'h1' | 'h2' | 'h3', text: string): Line => ({ kind, spans: [{ text }] });

describe('blocks from an outline', () => {
  it('opens with a hero and starts a text block at each second-level heading', () => {
    const { blocks, problems } = blocksFromOutline([
      h('h1', 'Babyfotos in Wien'),
      p('Entspannt im Studio.'),
      h('h2', 'Ablauf'),
      p('Wir nehmen uns Zeit.'),
      { kind: 'li', list: 0, ordered: false, spans: [{ text: 'Eine Stunde' }] },
      { kind: 'li', list: 0, ordered: false, spans: [{ text: 'Zwei Outfits' }] },
      h('h2', 'Preise'),
      p('Ab dem ', {}),
    ]);
    expect(problems).toEqual([]);
    expect(blocks.map((block) => block.type)).toEqual(['hero', 'rich-text', 'rich-text']);
    expect(blocks[0]).toMatchObject({ heading: 'Babyfotos in Wien', text: 'Entspannt im Studio.' });
    expect(
      pageDocumentSchema.safeParse({ title: 'T', seoTitle: null, seoDescription: null, blocks })
        .success,
    ).toBe(true);
  });

  it('keeps links the vocabulary allows, without their trailing slash, and drops the rest', () => {
    const { blocks } = blocksFromOutline([
      h('h1', 'Kontakt'),
      {
        kind: 'p',
        spans: [
          { text: 'Zur ' },
          { text: 'Warteliste', href: '/warteliste/' },
          { text: ' oder ' },
          { text: 'hier', href: 'javascript:alert(1)' },
        ],
      },
    ]);
    const paragraph = (blocks[0] as { text?: string }).text === undefined ? blocks[1] : undefined;
    expect(JSON.stringify(blocks)).toContain('"href":"/warteliste"');
    expect(JSON.stringify(blocks)).not.toContain('javascript');
    expect(paragraph === undefined || paragraph.type === 'rich-text').toBe(true);
  });

  it('keeps a quotation the studio published, as an italic paragraph', () => {
    const { blocks, problems } = blocksFromOutline([
      h('h1', 'A'),
      { kind: 'quote', spans: [{ text: 'Toll!' }] },
    ]);
    expect(problems).toEqual([]);
    expect(blocks[1]).toMatchObject({
      type: 'rich-text',
      body: {
        content: [{ type: 'paragraph', content: [{ text: 'Toll!', marks: [{ type: 'italic' }] }] }],
      },
    });
  });

  it('turns accordion questions into an FAQ under the heading above them, answers from the page or given', () => {
    const { blocks, problems } = blocksFromOutline(
      [
        h('h1', 'FAQ'),
        h('h2', 'Buchung'),
        { kind: 'question', spans: [{ text: 'Wie buche ich?' }] },
        p('Über das Formular.'),
        { kind: 'question', spans: [{ text: 'Wann?' }] },
        { kind: 'question', spans: [{ text: 'Ohne Antwort?' }] },
      ],
      { answers: new Map([['Wann?', 'Zwei Wochen vorher.']]) },
    );
    expect(blocks[1]).toMatchObject({
      type: 'faq',
      heading: 'Buchung',
      items: [{ question: 'Wie buche ich?' }, { question: 'Wann?' }],
    });
    expect(JSON.stringify(blocks[1])).toContain('Zwei Wochen vorher.');
    expect(problems).toEqual(['answer_missing']);
  });

  it('keeps a slot where reviews stood, and counts words without them', () => {
    const lines: Line[] = [
      h('h1', 'Start'),
      { kind: 'reviews', slot: 'home-1', heading: 'Kundenstimmen' },
      p('drei Wörter hier'),
    ];
    expect(blocksFromOutline(lines).blocks[1]).toMatchObject({ type: 'reviews', slot: 'home-1' });
    expect(outlineWords(lines)).toBe(4);
  });

  it('makes one piece of formatted text for a footer', () => {
    const { doc } = docFromOutline([h('h3', 'Kontakt'), p('Beispielgasse 1')]);
    expect(doc).toMatchObject({
      type: 'doc',
      content: [{ type: 'heading' }, { type: 'paragraph' }],
    });
  });
});

describe('a pack page as a page', () => {
  const page: PackPage = {
    path: '/kundenstimmen',
    locale: 'de',
    title: 'Kundenstimmen',
    seoTitle: 'Kundenstimmen | Studio',
    seoDescription: null,
    blocks: [
      { type: 'hero', id: 'hero', heading: 'Kundenstimmen', actions: [] },
      {
        type: 'reviews',
        id: 'reviews-1',
        slot: 'k-1',
        heading: 'Was Kunden sagen',
        count: 2,
        words: 30,
      },
    ],
    problems: [],
    words: 1,
  };

  it('fills a review slot from the private part', () => {
    const document = documentOf(page, [
      {
        slot: 'k-1',
        heading: 'Was Kunden sagen',
        source: 'google',
        items: [{ author: 'A. B.', quote: 'Sehr schön.', rating: 5 }],
      },
    ]);
    expect(document.blocks[1]).toMatchObject({
      type: 'reviews',
      items: [{ author: 'A. B.', source: 'google' }],
    });
  });

  it('fills it with invented reviews of the same size without the private part', () => {
    const document = documentOf(page, undefined);
    expect(document.blocks[1]).toMatchObject({ type: 'reviews' });
    const items = standInReviews(2, 30);
    expect(items).toHaveLength(2);
    expect(items.every((item) => item.author.startsWith('Beispiel'))).toBe(true);
  });

  it('leaves a slot out when it held nothing', () => {
    const empty = { ...page, blocks: [page.blocks[0] ?? {}, { ...page.blocks[1], count: 0 }] };
    expect(documentOf(empty, undefined).blocks).toHaveLength(1);
  });
});
