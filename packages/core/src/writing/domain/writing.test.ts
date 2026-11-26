import { describe, expect, it } from 'vitest';
import { finishDraft, type DraftDocument } from '../../site/domain/draft.ts';
import { pageDocumentSchema } from '../../site/domain/document.ts';
import { applyWriting, canonical, undoWriting } from './apply.ts';
import { checkLanding, checkPost, checkSection } from './check.ts';
import { inventions, translationProblems } from './guard.ts';
import type { ComposeInput } from './schemas.ts';
import { checkTranslation, unitsOf } from './translate.ts';

const input: ComposeInput = {
  facts: {
    language: 'en',
    studioName: 'Harbour Light Studio',
    place: 'Bristol',
    about: ['I photograph families by the sea, in natural light.'],
    services: [{ name: 'Family session', summary: 'An hour on the beach for the whole family.' }],
  },
  brief: 'A section about what to wear for a beach session',
  pageTitle: 'Family sessions',
};

const guard = (texts: string[]) =>
  inventions({
    texts,
    known: ['I photograph families by the sea. Sessions since 2014.'],
    language: 'en',
    voiceFrom: ['I photograph families by the sea.'],
  });

describe('the guard for written copy', () => {
  it('lets the facts stand', () => {
    expect(guard(['I photograph families by the sea, since 2014.'])).toEqual([]);
  });

  it('refuses a number, a claim, a testimonial and another voice', () => {
    expect(guard(['Over 500 happy families.'])).toEqual(['number:500']);
    expect(guard(['The best family photographer.'])).toEqual(['claim:best']);
    expect(guard(['Our clients say it was magic.'])).toEqual(['testimonial', 'voice:we']);
    expect(guard(['“It was the loveliest morning of the year,” wrote Anna.'])).toEqual([
      'testimonial',
    ]);
    expect(guard(['We love the sea.'])).toEqual(['voice:we']);
  });

  it('lets a word or two in quotation marks stand: a name is not a testimonial', () => {
    expect(guard(['I call it the “golden hour” by the sea.'])).toEqual([]);
  });

  it('holds a translation to its own source', () => {
    const languages = { from: 'de', to: 'en' } as const;
    expect(
      translationProblems(
        'Seit 2014 fotografiere ich.',
        'I have photographed since 2014.',
        languages,
      ),
    ).toEqual([]);
    expect(
      translationProblems('Ich fotografiere.', 'I have photographed for 10 years.', languages),
    ).toEqual(['number:10']);
    expect(translationProblems('Ich fotografiere.', 'The best photographer.', languages)).toEqual([
      'claim',
    ]);
    expect(translationProblems('Ich fotografiere.', 'We photograph.', languages)).toEqual([
      'voice:we',
    ]);
    expect(
      translationProblems('Preisgekrönt seit 2014.', 'Award-winning since 2014.', languages),
    ).toEqual([]);
  });
});

describe('a model answer becomes blocks', () => {
  it('turns a section into one block of formatted text that the vocabulary takes', () => {
    const checked = checkSection(
      { heading: 'What to wear', paragraphs: ['Soft colours work well by the sea.', ''] },
      input,
    );
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.written.blocks).toHaveLength(1);
    const page = pageDocumentSchema.safeParse({
      title: 'Family sessions',
      seoTitle: null,
      seoDescription: null,
      blocks: checked.written.blocks.map((block, at) => ({ ...block, id: `b${String(at)}` })),
    });
    expect(page.success).toBe(true);
  });

  it('keeps an answer that invents as failed, with its codes, and never repairs it', () => {
    const checked = checkSection(
      { heading: 'What to wear', paragraphs: ['Rated 5 stars by 200 families.'] },
      input,
    );
    expect(checked).toEqual({
      ok: false,
      problems: ['claim:rated', 'claim:stars', 'number:200', 'number:5'],
    });
  });

  it('builds a landing page: an opening, its sections and a search description', () => {
    const checked = checkLanding(
      {
        heroHeading: 'Family sessions by the sea',
        heroText: 'An hour on the beach for the whole family.',
        sections: [
          { heading: 'How it goes', paragraphs: ['I meet you at the beach.'] },
          { heading: '', paragraphs: [] },
          { heading: 'Light', paragraphs: ['Natural light, early or late.'] },
        ],
        searchDescription: 'Family photographs on the beach in Bristol.',
      },
      input,
    );
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.written.blocks.map((block) => block.type)).toEqual([
      'hero',
      'rich-text',
      'rich-text',
    ]);
    expect(checked.written.fields).toEqual({
      seoDescription: 'Family photographs on the beach in Bristol.',
    });
  });

  it('puts a post’s opening paragraph before its first heading', () => {
    const checked = checkPost(
      {
        title: 'What to wear on the beach',
        searchDescription: 'Colours and clothes for a family session by the sea.',
        intro: 'Clothes matter less than you think.',
        sections: [{ heading: 'Colours', paragraphs: ['Soft colours work well.'] }],
      },
      input,
    );
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    const body = checked.written.blocks[0]?.body as { content: { type: string }[] };
    expect(body.content.map((node) => node.type)).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(checked.written.fields.title).toBe('What to wear on the beach');
  });
});

const source = pageDocumentSchema.parse({
  title: 'Familien',
  seoTitle: null,
  seoDescription: 'Familienfotos am Meer.',
  blocks: [
    {
      type: 'hero',
      id: 'hero',
      heading: 'Familien am Meer',
      text: 'Seit 2014 fotografiere ich.',
      actions: [],
    },
    {
      type: 'reviews',
      id: 'reviews',
      heading: 'Stimmen',
      items: [{ quote: 'Wunderbar, danke!', author: 'Anna', source: 'direct' }],
    },
  ],
});

describe('a translation', () => {
  it('sends the studio’s texts and never a review', () => {
    const { units } = unitsOf(source);
    expect(units.map((unit) => unit.text)).toEqual([
      'Familien',
      'Familienfotos am Meer.',
      'Familien am Meer',
      'Seit 2014 fotografiere ich.',
    ]);
    expect(units.some((unit) => unit.text.includes('Wunderbar') || unit.text === 'Stimmen')).toBe(
      false,
    );
  });

  it('puts each text back in its place, and the reviews as they were', () => {
    const { units } = unitsOf(source);
    const english: Record<string, string> = {
      Familien: 'Families',
      'Familienfotos am Meer.': 'Family photographs by the sea.',
      'Familien am Meer': 'Families by the sea',
      'Seit 2014 fotografiere ich.': 'I have photographed since 2014.',
    };
    const checked = checkTranslation(
      { units: units.map((unit) => ({ key: unit.key, text: english[unit.text] ?? '' })) },
      source,
      { from: 'de', to: 'en' },
    );
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.written.fields).toEqual({
      title: 'Families',
      seoDescription: 'Family photographs by the sea.',
    });
    expect(checked.written.blocks[0]).toMatchObject({ heading: 'Families by the sea' });
    expect(checked.written.blocks[1]).toMatchObject({ heading: 'Stimmen' });
    expect(checked.written.blocks.every((block) => block.id === undefined)).toBe(true);
  });

  it('fails as a whole when a text is missing or the words came back unchanged', () => {
    const { units } = unitsOf(source);
    expect(checkTranslation({ units: [] }, source, { from: 'de', to: 'en' })).toEqual({
      ok: false,
      problems: ['missing'],
    });
    expect(checkTranslation({ units }, source, { from: 'de', to: 'en' })).toEqual({
      ok: false,
      problems: ['untranslated'],
    });
  });
});

const studioPage: DraftDocument = {
  title: 'Family sessions',
  seoTitle: null,
  seoDescription: null,
  blocks: [
    { type: 'hero', id: 'hero', heading: 'Families', actions: [] },
    {
      type: 'rich-text',
      id: 'rich-text',
      body: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mine.' }] }],
      },
    },
  ],
};

const section = checkSection(
  { heading: 'What to wear', paragraphs: ['Soft colours work well by the sea.'] },
  input,
);
const written = section.ok ? section.written : { blocks: [], fields: {} };

describe('applying a draft', () => {
  it('only adds: every block and field the studio wrote is there afterwards, unchanged', () => {
    const before = canonical(studioPage.blocks);
    const result = applyWriting(
      studioPage,
      { ...written, fields: { title: 'Other', seoDescription: 'Found.' } },
      1,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { document } = result;
    expect(document.blocks.map((block) => block.id)).toEqual(['hero', 'rich-text-2', 'rich-text']);
    expect(canonical(document.blocks.filter((block) => block.id !== 'rich-text-2'))).toBe(before);
    expect(document.title).toBe('Family sessions');
    expect(document.seoDescription).toBe('Found.');
    expect(result.applied.fields).toEqual({ seoDescription: 'Found.' });
    expect(canonical(studioPage.blocks)).toBe(before);
  });

  it('never puts anything above the page’s opening, and never adds a second one', () => {
    const landing = {
      blocks: [{ type: 'hero', heading: 'New', actions: [] }, ...written.blocks],
      fields: {},
    };
    const result = applyWriting(studioPage, landing, 0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.skipped).toBe(1);
    expect(result.document.blocks.map((block) => block.id)).toEqual([
      'hero',
      'rich-text-2',
      'rich-text',
    ]);
    expect(finishDraft(result.document).ok).toBe(true);
  });

  it('gives an empty page the opening first', () => {
    const empty: DraftDocument = { title: 'New', seoTitle: null, seoDescription: null, blocks: [] };
    const result = applyWriting(empty, {
      blocks: [...written.blocks, { type: 'hero', heading: 'New', actions: [] }],
      fields: {},
    });
    expect(result.ok && result.document.blocks.map((block) => block.type)).toEqual([
      'hero',
      'rich-text',
    ]);
  });

  it('refuses what the page cannot hold', () => {
    const full: DraftDocument = {
      ...studioPage,
      blocks: Array.from({ length: 40 }, (_, at) => ({ type: 'faq', id: `faq-${String(at)}` })),
    };
    expect(applyWriting(full, written)).toEqual({ ok: false, code: 'too_many_blocks' });
  });
});

describe('undoing it', () => {
  it('takes back exactly what was added, even with the keys in another order', () => {
    const result = applyWriting(
      studioPage,
      { ...written, fields: { seoDescription: 'Found.' } },
      1,
    );
    if (!result.ok) throw new Error('not applied');
    const reordered = JSON.parse(JSON.stringify(result.document)) as DraftDocument;
    reordered.blocks = reordered.blocks.map((block) =>
      Object.fromEntries(Object.entries(block).reverse()),
    );
    const undone = undoWriting(reordered, result.applied);
    expect(undone.removed).toBe(1);
    expect(undone.kept).toBe(0);
    expect(canonical(undone.document.blocks)).toBe(canonical(studioPage.blocks));
    expect(undone.document.seoDescription).toBeNull();
  });

  it('keeps a block and a field the person changed after applying', () => {
    const result = applyWriting(
      studioPage,
      { ...written, fields: { seoDescription: 'Found.' } },
      1,
    );
    if (!result.ok) throw new Error('not applied');
    const edited: DraftDocument = {
      ...result.document,
      seoDescription: 'My own words.',
      blocks: result.document.blocks.map((block) =>
        block.id === 'rich-text-2' ? { ...block, body: { type: 'doc', content: [] } } : block,
      ),
    };
    const undone = undoWriting(edited, result.applied);
    expect(undone.removed).toBe(0);
    expect(undone.kept).toBe(1);
    expect(undone.document.seoDescription).toBe('My own words.');
    expect(undone.document.blocks).toHaveLength(3);
  });
});
