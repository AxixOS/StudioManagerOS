import { describe, expect, it } from 'vitest';
import { richTextFromEditor, richTextSchema } from './rich-text.ts';

/** What a ProseMirror-based editor writes for a short text: more than a page may hold. */
const fromEditor = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { level: 2, textAlign: null },
      content: [{ type: 'text', text: 'About us' }],
    },
    {
      type: 'paragraph',
      attrs: { textAlign: null },
      content: [
        { type: 'text', text: 'We work ' },
        { type: 'text', text: 'slowly', marks: [{ type: 'bold' }, { type: 'underline' }] },
        { type: 'text', text: ' and read ' },
        {
          type: 'text',
          text: 'the light',
          marks: [
            {
              type: 'link',
              attrs: {
                href: '/about#light',
                target: '_blank',
                rel: 'noopener noreferrer nofollow',
                class: null,
              },
            },
          ],
        },
      ],
    },
    {
      type: 'orderedList',
      attrs: { start: 1, type: null },
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }],
        },
      ],
    },
  ],
};

describe('formatted text from an editor', () => {
  it('is cut down to what a page may hold: no target on a link, no start on a list', () => {
    const read = richTextFromEditor(fromEditor);
    expect(richTextSchema.safeParse(fromEditor).success).toBe(false);
    expect(richTextSchema.parse(read)).toEqual({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'About us' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'We work ' },
            { type: 'text', text: 'slowly', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' and read ' },
            {
              type: 'text',
              text: 'the light',
              marks: [{ type: 'link', attrs: { href: '/about#light' } }],
            },
          ],
        },
        {
          type: 'orderedList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }],
            },
          ],
        },
      ],
    });
  });

  it('keeps a node the vocabulary does not know, so it is refused by name and not lost quietly', () => {
    const quoted = {
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Somebody said' }] }],
        },
      ],
    };
    const read = richTextFromEditor(quoted);
    expect(read).toEqual(quoted);
    expect(richTextSchema.safeParse(read).success).toBe(false);
  });

  it('still refuses a link that leads where no link may', () => {
    const read = richTextFromEditor({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'here',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)', target: null } }],
            },
          ],
        },
      ],
    });
    const parsed = richTextSchema.safeParse(read);
    expect(parsed.success ? [] : parsed.error.issues.map((issue) => issue.message)).toEqual([
      'link_invalid',
    ]);
  });

  it('leaves an empty paragraph empty: finishing the draft is what clears it away', () => {
    expect(richTextFromEditor({ type: 'doc', content: [{ type: 'paragraph' }] })).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph' }],
    });
  });
});
