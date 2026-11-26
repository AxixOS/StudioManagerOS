import { describe, expect, it } from 'vitest';
import { sampleBlocks, samplePage } from '../../testing/sample-blocks.ts';
import {
  draftDocumentSchema,
  finishDraft,
  MAX_DRAFT_CHARACTERS,
  nextBlockId,
  toDraft,
  updateDraft,
  type DraftDocument,
} from './draft.ts';

const draft = (blocks: DraftDocument['blocks'], title = 'Prices'): DraftDocument => ({
  title,
  seoTitle: null,
  seoDescription: null,
  blocks,
});

const issuesOf = (document: DraftDocument): string[] => {
  const finished = finishDraft(document);
  return finished.ok
    ? []
    : finished.issues.map((issue) => `${issue.path.join('.')}: ${issue.code}`);
};

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

describe('a working copy', () => {
  it('holds a page that is not finished: a block with nothing in it yet', () => {
    const unfinished = draft([{ type: 'faq', id: 'faq', heading: '', items: [] }], '');
    expect(draftDocumentSchema.safeParse(unfinished).success).toBe(true);
  });

  it('holds every finished page', () => {
    expect(finishDraft(toDraft(samplePage))).toEqual({ ok: true, document: samplePage });
  });

  it('is refused when it is larger than any page could be', () => {
    const huge = draft([{ type: 'rich-text', id: 'a', filler: 'x'.repeat(MAX_DRAFT_CHARACTERS) }]);
    const parsed = draftDocumentSchema.safeParse(huge);
    expect(parsed.success ? [] : parsed.error.issues.map((issue) => issue.message)).toEqual([
      'draft_too_large',
    ]);
  });

  it('is refused when it holds something that is not text, a number, a list or a record', () => {
    const odd = { ...draft([]), blocks: [{ type: 'faq', id: 'faq', when: new Date() }] };
    expect(draftDocumentSchema.safeParse(odd).success).toBe(false);
  });
});

describe('finishing a working copy', () => {
  it('names what is missing by its place, and never guesses it', () => {
    const unfinished = draft([
      { type: 'faq', id: 'faq', heading: '  ', items: [{ question: 'When?', answer: null }] },
    ]);
    expect(issuesOf({ ...unfinished, title: '' })).toEqual([
      'title: title_missing',
      'blocks.0.heading: missing',
      'blocks.0.items.0.answer: missing',
    ]);
  });

  it('drops what an editor leaves behind: empty paragraphs, an empty list, a field cleared again', () => {
    const typed = draft([
      {
        ...sampleBlocks.cta,
        text: '   ',
        secondaryAction: { label: '', href: '' },
        showFrom: '',
        showUntil: null,
      },
      {
        type: 'rich-text',
        id: 'about',
        body: {
          type: 'doc',
          content: [
            { type: 'paragraph' },
            paragraph('We work slowly.'),
            { type: 'paragraph', content: [{ type: 'text', text: '   ' }] },
            {
              type: 'bulletList',
              content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }],
            },
          ],
        },
      },
    ]);
    const finished = finishDraft(typed);
    expect(finished).toEqual({
      ok: true,
      document: {
        title: 'Prices',
        seoTitle: null,
        seoDescription: null,
        blocks: [
          {
            type: 'cta',
            id: sampleBlocks.cta.id,
            heading: sampleBlocks.cta.heading,
            action: sampleBlocks.cta.action,
          },
          {
            type: 'rich-text',
            id: 'about',
            body: { type: 'doc', content: [paragraph('We work slowly.')] },
          },
        ],
      },
    });
  });

  it('keeps the space between two words that are formatted differently', () => {
    const body: DraftDocument['blocks'][number][string] = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'slow' },
            { type: 'text', text: ' ' },
            { type: 'text', text: 'light', marks: [{ type: 'bold' }] },
            { type: 'text', text: '' },
          ],
        },
      ],
    };
    const finished = finishDraft(draft([{ type: 'rich-text', id: 'about', body }]));
    if (!finished.ok) throw new Error('The text was refused.');
    expect(JSON.stringify(finished.document.blocks[0])).toContain(
      '{"type":"text","text":"slow"},{"type":"text","text":" "},{"type":"text","text":"light"',
    );
  });

  it('a button with a label and no link is a mistake, not a button to drop', () => {
    const half = draft([{ ...sampleBlocks.cta, action: { label: 'Book', href: '' } }]);
    expect(issuesOf(half)).toEqual(['blocks.0.action.href: missing']);
  });

  it('a row of a list keeps its place, so the third row that is empty is named as the third', () => {
    const rows = draft([
      {
        ...sampleBlocks.services,
        items: [{ title: 'Families' }, { title: 'Portraits' }, { title: '', text: '' }],
      },
    ]);
    expect(issuesOf(rows)).toEqual(['blocks.0.items.2.title: missing']);
  });

  it('passes on the vocabulary’s own complaints by their codes', () => {
    const wrong = draft([
      sampleBlocks.faq,
      { ...sampleBlocks.hero, id: 'faq', actions: [{ label: 'Go', href: 'javascript:alert(1)' }] },
      { ...sampleBlocks['trust-facts'], items: [{ value: '12', label: 'years' }] },
    ]);
    expect(issuesOf(wrong)).toEqual([
      'blocks.1.actions.0.href: link_invalid',
      'blocks.2.items: too_few',
      'blocks.1.id: block_id_repeated',
      'blocks.1.type: hero_not_first',
    ]);
  });

  it('search texts that were cleared are no search texts', () => {
    const cleared = { ...toDraft(samplePage), seoTitle: ' ', seoDescription: '' };
    const finished = finishDraft(cleared);
    expect(finished.ok && finished.document.seoTitle).toBeNull();
    expect(finished.ok && finished.document.seoDescription).toBeNull();
  });

  it('a block of a kind nobody defined is refused, not kept', () => {
    expect(issuesOf(draft([{ type: 'marquee', id: 'm', text: 'Hello' }]))).toEqual([
      'blocks.0.type: invalid',
    ]);
  });
});

describe('changing one place in a working copy', () => {
  const page = draft([
    { type: 'faq', id: 'faq', heading: 'Questions', items: [{ question: 'When?' }, {}] },
    { type: 'cta', id: 'cta', heading: 'Book', action: { label: 'Go', href: '/book' } },
  ]);

  it('changes that place and nothing else, and leaves the copy it was given alone', () => {
    const next = updateDraft(page, ['blocks', 0, 'items', 1, 'question'], () => 'Where?');
    expect(next.blocks[0]?.items).toEqual([{ question: 'When?' }, { question: 'Where?' }]);
    expect(next.blocks[1]).toBe(page.blocks[1]);
    expect(page.blocks[0]?.items).toEqual([{ question: 'When?' }, {}]);
  });

  it('hands the change what stands there now, not what stood there when the page was drawn', () => {
    const typed = updateDraft(page, ['blocks', 0, 'heading'], () => 'Questions and answers');
    const more = updateDraft(
      typed,
      ['blocks', 0, 'heading'],
      (now) => `${typeof now === 'string' ? now : ''}, all of them`,
    );
    expect(more.blocks[0]?.heading).toBe('Questions and answers, all of them');
  });

  it('takes a value out of its record when the change answers with nothing', () => {
    const next = updateDraft(page, ['blocks', 1, 'action'], () => undefined);
    expect(next.blocks[1]).toEqual({ type: 'cta', id: 'cta', heading: 'Book' });
  });

  it('changes nothing for a row that is no longer there', () => {
    expect(updateDraft(page, ['blocks', 0, 'items', 7, 'question'], () => 'Late')).toEqual(page);
    expect(updateDraft(page, ['blocks', 9, 'heading'], () => 'Late')).toEqual(page);
  });

  it('keeps the outline of a page whatever is changed at the top', () => {
    expect(updateDraft(page, ['title'], () => undefined).title).toBe('');
    expect(updateDraft(page, ['seoTitle'], () => 'Prices in Vienna').seoTitle).toBe(
      'Prices in Vienna',
    );
    expect(updateDraft(page, ['seoTitle'], () => undefined).seoTitle).toBeNull();
    expect(updateDraft(page, ['blocks'], () => 'nonsense').blocks).toEqual([]);
  });
});

describe('naming a new block', () => {
  it('uses the kind as the name, and counts up where the kind is there already', () => {
    expect(nextBlockId([], 'faq')).toBe('faq');
    expect(nextBlockId(['faq'], 'faq')).toBe('faq-2');
    expect(nextBlockId(['faq', 'faq-2', 'top'], 'faq')).toBe('faq-3');
  });
});
