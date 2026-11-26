/**
 * Formatted text inside a block: paragraphs, headings, lists, bold, italic and
 * links. It is stored as a small tree, never as HTML, so a studio cannot paste
 * a script and the renderer never has to trust a string (ADR 0013).
 *
 * The shape is a subset of the document format that ProseMirror-based editors
 * read and write, so the editor in Phase 6 needs no second format.
 */
import { z } from 'zod';
import { hrefSchema } from './link.ts';

const mark = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('bold') }),
  z.strictObject({ type: z.literal('italic') }),
  z.strictObject({ type: z.literal('link'), attrs: z.strictObject({ href: hrefSchema }) }),
]);

const text = z.strictObject({
  type: z.literal('text'),
  text: z.string().min(1).max(2000),
  marks: z.array(mark).max(3).optional(),
});

const paragraph = z.strictObject({
  type: z.literal('paragraph'),
  content: z.array(text).min(1).max(100),
});

const heading = z.strictObject({
  type: z.literal('heading'),
  // Level 1 belongs to the page; a block's own heading is level 2.
  attrs: z.strictObject({ level: z.union([z.literal(2), z.literal(3)]) }),
  content: z.array(text).min(1).max(20),
});

const listItem = z.strictObject({
  type: z.literal('listItem'),
  content: z.array(paragraph).min(1).max(5),
});

const bulletList = z.strictObject({
  type: z.literal('bulletList'),
  content: z.array(listItem).min(1).max(50),
});

const orderedList = z.strictObject({
  type: z.literal('orderedList'),
  content: z.array(listItem).min(1).max(50),
});

/** Paragraphs and lists: for a block that already has a heading of its own. */
export const proseSchema = z.strictObject({
  type: z.literal('doc'),
  content: z
    .array(z.discriminatedUnion('type', [paragraph, bulletList, orderedList]))
    .min(1)
    .max(60),
});

/** The same, with headings: for a free-standing text block. */
export const richTextSchema = z.strictObject({
  type: z.literal('doc'),
  content: z
    .array(z.discriminatedUnion('type', [paragraph, heading, bulletList, orderedList]))
    .min(1)
    .max(200),
});

export type RichText = z.infer<typeof richTextSchema>;
export type Prose = z.infer<typeof proseSchema>;
export type RichTextNode = RichText['content'][number];
export type RichTextSpan = z.infer<typeof text>;

const textOf = (spans: readonly RichTextSpan[]): string => spans.map((span) => span.text).join('');

/** The words alone, one line per paragraph or list item. For structured data and summaries. */
export function plainText(document: RichText | Prose): string {
  const lines: string[] = [];
  for (const node of document.content) {
    if (node.type === 'paragraph' || node.type === 'heading') {
      lines.push(textOf(node.content));
    } else {
      for (const item of node.content) {
        lines.push(item.content.map((part) => textOf(part.content)).join(' '));
      }
    }
  }
  return lines.join('\n');
}

const isNode = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function markFromEditor(mark: unknown): unknown[] {
  if (!isNode(mark)) return [];
  if (mark.type === 'bold' || mark.type === 'italic') return [{ type: mark.type }];
  if (mark.type === 'link' && isNode(mark.attrs) && typeof mark.attrs.href === 'string') {
    return [{ type: 'link', attrs: { href: mark.attrs.href } }];
  }
  return [];
}

/**
 * What a ProseMirror-based editor hands back, cut down to what the vocabulary
 * has. Such an editor writes more than a page may hold: a link carries a
 * target and a class, a numbered list the number it starts at. Marks and
 * attributes the vocabulary does not know are dropped. A node it does not know
 * stays as it is, so the vocabulary refuses it by name instead of words going
 * missing without a trace.
 */
export function richTextFromEditor(node: unknown): unknown {
  if (!isNode(node)) return node;
  const content = Array.isArray(node.content)
    ? { content: node.content.map(richTextFromEditor) }
    : {};
  switch (node.type) {
    case 'text': {
      const marks = Array.isArray(node.marks) ? node.marks.flatMap(markFromEditor) : [];
      return { type: 'text', text: node.text, ...(marks.length === 0 ? {} : { marks }) };
    }
    case 'heading':
      return {
        type: 'heading',
        attrs: { level: isNode(node.attrs) ? node.attrs.level : undefined },
        ...content,
      };
    case 'doc':
    case 'paragraph':
    case 'bulletList':
    case 'orderedList':
    case 'listItem':
      return { type: node.type, ...content };
    default:
      return node;
  }
}
