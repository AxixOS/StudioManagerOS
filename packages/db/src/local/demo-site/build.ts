/**
 * Small helpers for writing the demo studios' pages by hand.
 *
 * This package cannot import the block vocabulary (it sits below the command
 * layer), so the content is plain data here. A test in `packages/core` reads
 * every demo page through the real schemas, so a mistake fails the build.
 */

export interface DemoPage {
  /** A name for this page inside its studio's demo, so a translation can point at the original. */
  key: string;
  locale: 'de' | 'en';
  path: string;
  /** What the page is for, fixed when it is made. A page when not said. */
  kind?: 'page' | 'landing' | 'post';
  navOrder: number | null;
  translationOf?: string;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  blocks: Record<string, unknown>[];
}

export interface DemoSite {
  look: { layout: string; palette: string };
  pages: DemoPage[];
}

type Span = Record<string, unknown>;

/** Plain text, or text with a style: `bold('…')`, `link('…', '/prices')`. */
const span = (part: string | Span): Span =>
  typeof part === 'string' ? { type: 'text', text: part } : part;

export const bold = (text: string): Span => ({ type: 'text', text, marks: [{ type: 'bold' }] });

export const link = (text: string, href: string): Span => ({
  type: 'text',
  text,
  marks: [{ type: 'link', attrs: { href } }],
});

/** A paragraph. */
export const p = (...parts: (string | Span)[]): Record<string, unknown> => ({
  type: 'paragraph',
  content: parts.map(span),
});

/** A heading inside free text. */
export const h = (level: 2 | 3, text: string): Record<string, unknown> => ({
  type: 'heading',
  attrs: { level },
  content: [span(text)],
});

/** A bulleted list. */
export const ul = (...items: string[]): Record<string, unknown> => ({
  type: 'bulletList',
  content: items.map((item) => ({ type: 'listItem', content: [p(item)] })),
});

/** Formatted text: the body of a text block, or the answer to a question. */
export const text = (...nodes: Record<string, unknown>[]): Record<string, unknown> => ({
  type: 'doc',
  content: nodes,
});

/** One of the demo pictures, with the words that describe it. */
export const picture = (name: string, alt: string): Record<string, unknown> => ({
  source: 'demo',
  name,
  alt,
});

/** An amount in minor units: `fixed(29000, 'EUR')` is 290 euros. */
export const fixed = (amountMinor: number, currency: string): Record<string, unknown> => ({
  kind: 'fixed',
  amountMinor,
  currency,
});

export const from = (amountMinor: number, currency: string): Record<string, unknown> => ({
  kind: 'from',
  amountMinor,
  currency,
});

export const onRequest: Record<string, unknown> = { kind: 'on-request' };
