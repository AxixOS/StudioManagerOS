/**
 * A page of the old site as an outline, and the blocks it becomes (ADR 0062).
 *
 * The jobs app reads the HTML the old site served (or a blog post's stored
 * HTML) into this outline; nothing here parses HTML. The outline keeps what a
 * reader sees: headings, paragraphs, list items, and inside them links, bold
 * and italic. The blocks are the vocabulary's own (`rich-text`, a `hero`), so
 * the migrated site is drawn by the one renderer like every other.
 *
 * Words are never dropped without a trace: what does not fit a block's limits
 * is cut where it must be and named in `problems`.
 */
import { z } from 'zod';
import { isAllowedHref } from '../../site/domain/link.ts';

export const spanSchema = z.strictObject({
  text: z.string().min(1),
  href: z.string().optional(),
  bold: z.literal(true).optional(),
  italic: z.literal(true).optional(),
});

export const lineSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    /** `question`: the question of an accordion, whose answer the page may not hold. */
    kind: z.enum(['h1', 'h2', 'h3', 'p', 'quote', 'question']),
    spans: z.array(spanSchema).min(1),
  }),
  z.strictObject({
    kind: z.literal('li'),
    /** Items of the same list share a number; `ordered` for a numbered one. */
    list: z.int().min(0),
    ordered: z.boolean(),
    spans: z.array(spanSchema).min(1),
  }),
  /** Where clients' reviews stood. Their words are kept apart from the page (ADR 0062). */
  z.strictObject({ kind: z.literal('reviews'), slot: z.string().min(1), heading: z.string() }),
]);

export type Span = z.infer<typeof spanSchema>;
export type Line = z.infer<typeof lineSchema>;

const HERO_TEXT_MAX = 400;
const HEADING_MAX = 120;
const SPAN_MAX = 2000;
const NODES_PER_BLOCK = 200;
const MAX_BLOCKS = 40;

const lineText = (spans: readonly Span[]): string =>
  spans
    .map((span) => span.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

/** A link the vocabulary allows, or none: the words stay, the link goes. */
function hrefOf(href: string | undefined): string | undefined {
  if (href === undefined) return undefined;
  const inSite = href.startsWith('/') ? href.replace(/(.)\/(?=$|[?#])/, '$1') : href;
  return isAllowedHref(inSite) ? inSite : undefined;
}

type RichSpan = {
  type: 'text';
  text: string;
  marks?: ({ type: 'bold' } | { type: 'italic' } | { type: 'link'; attrs: { href: string } })[];
};

function richSpans(spans: readonly Span[], problems: string[]): RichSpan[] {
  const out: RichSpan[] = [];
  spans.forEach((span, index) => {
    let text = span.text.replace(/\s+/g, ' ');
    if (index === 0) text = text.trimStart();
    if (index === spans.length - 1) text = text.trimEnd();
    if (text === '') return;
    if (text.length > SPAN_MAX) {
      problems.push('span_cut');
      text = text.slice(0, SPAN_MAX);
    }
    const href = hrefOf(span.href);
    const marks: NonNullable<RichSpan['marks']> = [
      ...(span.bold === true ? [{ type: 'bold' as const }] : []),
      ...(span.italic === true ? [{ type: 'italic' as const }] : []),
      ...(href === undefined ? [] : [{ type: 'link' as const, attrs: { href } }]),
    ];
    const previous = out.at(-1);
    // The same formatting twice in a row is one span.
    if (
      previous !== undefined &&
      JSON.stringify(previous.marks) === JSON.stringify(marks.length === 0 ? undefined : marks)
    ) {
      previous.text += text;
      return;
    }
    out.push({ type: 'text', text, ...(marks.length === 0 ? {} : { marks }) });
  });
  return out.slice(0, 100);
}

const clipped = (text: string, max: number, problems: string[], code: string): string => {
  if (text.length <= max) return text;
  problems.push(code);
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trim();
};

export interface Converted {
  blocks: Record<string, unknown>[];
  /** Codes for what had to be cut or left out. Empty when every word arrived. */
  problems: string[];
}

/**
 * Blocks from an outline. The first top heading opens the page as a hero, with
 * the paragraph after it when that is short enough; every second-level heading
 * starts a new text block; a quotation stays as an italic paragraph (the page
 * is reproduced as it was); a reviews slot becomes a `reviews` block whose items are filled in
 * when the page is loaded; the questions of an accordion become an `faq` block,
 * each with the answer the page held or the one `answers` gives.
 */
export function blocksFromOutline(
  lines: readonly Line[],
  {
    hero = true,
    answers,
  }: {
    hero?: boolean;
    /** Answers to accordion questions, by question, where the page held only the question. */
    answers?: ReadonlyMap<string, string>;
  } = {},
): Converted {
  const problems: string[] = [];
  const blocks: Record<string, unknown>[] = [];
  let nodes: Record<string, unknown>[] = [];
  let list: { id: number; node: { type: string; content: unknown[] } } | undefined;
  let count = 0;
  const id = (prefix: string): string => `${prefix}-${++count}`;

  const close = (): void => {
    list = undefined;
    if (nodes.length === 0) return;
    blocks.push({ type: 'rich-text', id: id('text'), body: { type: 'doc', content: nodes } });
    nodes = [];
  };
  const add = (node: Record<string, unknown>): void => {
    if (nodes.length >= NODES_PER_BLOCK) close();
    nodes.push(node);
  };

  let index = 0;
  const first = lines[0];
  if (hero && first?.kind === 'h1') {
    const heading = clipped(lineText(first.spans), HEADING_MAX, problems, 'heading_cut');
    const next = lines[1];
    const text = next?.kind === 'p' ? lineText(next.spans) : '';
    // A hero's text is plain: a paragraph with a link in it stays a paragraph, so the link stays too.
    const linked = next?.kind === 'p' && next.spans.some((span) => span.href !== undefined);
    const withText = text !== '' && text.length <= HERO_TEXT_MAX && !linked;
    blocks.push({
      type: 'hero',
      id: 'hero',
      heading,
      ...(withText ? { text } : {}),
      actions: [],
    });
    index = withText ? 2 : 1;
  }

  // Questions of an accordion, gathered until something else stands on the page.
  let faq:
    | { heading: string; items: { question: string; answer: Record<string, unknown>[] }[] }
    | undefined;
  const closeFaq = (): void => {
    if (faq === undefined) return;
    const items = faq.items.flatMap((item) => {
      const given = answers?.get(item.question);
      const answer =
        item.answer.length > 0
          ? item.answer
          : given === undefined
            ? []
            : [{ type: 'paragraph', content: [{ type: 'text', text: given.slice(0, SPAN_MAX) }] }];
      if (answer.length === 0) problems.push('answer_missing');
      return answer.length === 0
        ? []
        : [{ question: item.question.slice(0, 200), answer: { type: 'doc', content: answer } }];
    });
    if (items.length > 0)
      blocks.push({ type: 'faq', id: id('faq'), heading: faq.heading, items: items.slice(0, 30) });
    faq = undefined;
  };

  for (const line of lines.slice(index)) {
    if (line.kind === 'question') {
      const question = lineText(line.spans);
      if (faq === undefined) {
        // The heading just above the questions is the list's own heading.
        const last = nodes.at(-1);
        const heading =
          last?.type === 'heading' ? ((last.content as { text: string }[])[0]?.text ?? '') : '';
        if (heading !== '') nodes.pop();
        close();
        faq = { heading: heading === '' ? 'FAQ' : heading, items: [] };
      }
      faq.items.push({ question, answer: [] });
      continue;
    }
    if (faq !== undefined && (line.kind === 'p' || line.kind === 'li')) {
      const spans = richSpans(line.spans, problems);
      if (spans.length > 0) faq.items.at(-1)?.answer.push({ type: 'paragraph', content: spans });
      continue;
    }
    closeFaq();
    if (line.kind === 'reviews') {
      close();
      blocks.push({ type: 'reviews', id: id('reviews'), slot: line.slot, heading: line.heading });
      continue;
    }
    // A quotation the studio published (a press line) stays, set apart in italics: a migration
    // reproduces the page. Clients' reviews were set apart before, and their names taken out.
    if (line.kind === 'quote') {
      const spans = richSpans(
        line.spans.map((span) => ({ ...span, italic: true as const })),
        problems,
      );
      if (spans.length > 0) {
        list = undefined;
        add({ type: 'paragraph', content: spans });
      }
      continue;
    }
    const spans = richSpans(line.spans, problems);
    if (spans.length === 0) continue;
    if (line.kind === 'h1' || line.kind === 'h2' || line.kind === 'h3') {
      // A second top heading is a section heading: the page has one, in its hero.
      if (line.kind !== 'h3') close();
      list = undefined;
      const text = clipped(lineText(line.spans), HEADING_MAX, problems, 'heading_cut');
      add({
        type: 'heading',
        attrs: { level: line.kind === 'h3' ? 3 : 2 },
        content: [{ type: 'text', text }],
      });
      continue;
    }
    if (line.kind === 'li') {
      if (list?.id !== line.list || !nodes.includes(list.node)) {
        list = {
          id: line.list,
          node: { type: line.ordered ? 'orderedList' : 'bulletList', content: [] },
        };
        add(list.node);
      }
      if (list.node.content.length >= 50) {
        problems.push('list_cut');
        continue;
      }
      list.node.content.push({
        type: 'listItem',
        content: [{ type: 'paragraph', content: spans }],
      });
      continue;
    }
    list = undefined;
    add({ type: 'paragraph', content: spans });
  }
  closeFaq();
  close();

  if (blocks.length > MAX_BLOCKS) {
    problems.push('blocks_merged');
    return { blocks: mergeTexts(blocks), problems };
  }
  return { blocks, problems };
}

/** Too many blocks for one page: neighbouring text blocks share one, as far as they fit. */
function mergeTexts(blocks: Record<string, unknown>[]): Record<string, unknown>[] {
  const merged: Record<string, unknown>[] = [];
  for (const block of blocks) {
    const previous = merged.at(-1);
    const content = (b: Record<string, unknown>): unknown[] =>
      (b.body as { content: unknown[] }).content;
    if (
      block.type === 'rich-text' &&
      previous?.type === 'rich-text' &&
      content(previous).length + content(block).length <= NODES_PER_BLOCK
    ) {
      content(previous).push(...content(block));
      continue;
    }
    merged.push(block);
  }
  return merged;
}

/** An outline as one piece of formatted text, for a place that holds one (a site's footer). */
export function docFromOutline(lines: readonly Line[]): {
  doc: Record<string, unknown> | null;
  problems: string[];
} {
  const { blocks, problems } = blocksFromOutline(lines, { hero: false });
  const content = blocks.flatMap((block) =>
    block.type === 'rich-text' ? (block.body as { content: unknown[] }).content : [],
  );
  return { doc: content.length === 0 ? null : { type: 'doc', content }, problems };
}

/** How many words an outline carries, counted as the inventory check counts them. */
export const outlineWords = (lines: readonly Line[]): number =>
  lines
    .flatMap((line) => (line.kind === 'reviews' ? [] : [lineText(line.spans)]))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
