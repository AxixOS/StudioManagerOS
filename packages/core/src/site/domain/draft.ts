/**
 * A page while it is being written (ADR 0037).
 *
 * The editor saves what was typed every few seconds, and what was typed is
 * often unfinished: a block that was just added has no heading yet. So a
 * working copy has the outline of a page and bounded size, and nothing more is
 * asked of it. It is never shown to the public and never drawn as it is.
 *
 * `finishDraft` is the one way from a working copy to a page: it clears away
 * what an editor leaves behind (an empty paragraph, a link nobody filled in)
 * and then holds the result to the block vocabulary. Pure rules only.
 */
import { z } from 'zod';
import { MAX_BLOCKS, pageDocumentSchema, type PageDocument } from './document.ts';

/** The most a working copy may hold, counted as written out. A long page is a tenth of this. */
export const MAX_DRAFT_CHARACTERS = 300_000;

export const draftDocumentSchema = z
  .strictObject({
    title: z.string().max(200),
    seoTitle: z.string().max(200).nullable(),
    seoDescription: z.string().max(1000).nullable(),
    /** Blocks as they stand in the editor. Each is held to the vocabulary when a version is cut. */
    blocks: z.array(z.record(z.string(), z.json())).max(MAX_BLOCKS, 'too_many_blocks'),
  })
  .refine((draft) => JSON.stringify(draft).length <= MAX_DRAFT_CHARACTERS, {
    message: 'draft_too_large',
  });

export type DraftDocument = z.infer<typeof draftDocumentSchema>;
/** One value in a working copy: text, a number, a list or a record of those. */
export type DraftValue = DraftDocument['blocks'][number][string];
type Json = DraftValue;
type JsonRecord = Record<string, Json>;

/** A finished page is a working copy too: the editor opens a version this way. */
export function toDraft(document: PageDocument): DraftDocument {
  // Written out and read back, so a key that holds nothing is gone, as it is in the database.
  return draftDocumentSchema.parse(JSON.parse(JSON.stringify(document)));
}

const isRecord = (value: Json | undefined): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isBlank = (value: string): boolean => value.trim() === '';

const wordsOf = (parts: Json[]): string =>
  parts.map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : '')).join('');

/** One node of formatted text, or nothing if it holds no words. A space between two words stays. */
function tidyNode(node: Json): Json[] {
  if (!isRecord(node)) return [node];
  const content = Array.isArray(node.content) ? node.content.flatMap(tidyNode) : [];
  switch (node.type) {
    case 'text':
      return node.text === '' ? [] : [node];
    case 'paragraph':
    case 'heading':
      return isBlank(wordsOf(content)) ? [] : [{ ...node, content }];
    case 'listItem':
    case 'bulletList':
    case 'orderedList':
      return content.length === 0 ? [] : [{ ...node, content }];
    default:
      // Not a node the vocabulary knows. It stays, and the vocabulary refuses it by name.
      return [node];
  }
}

/** Formatted text without the empty paragraphs an editor leaves behind, or nothing if no words are left. */
function tidyRichText(document: JsonRecord): JsonRecord | undefined {
  const content = Array.isArray(document.content) ? document.content.flatMap(tidyNode) : [];
  return content.length === 0 ? undefined : { ...document, content };
}

function tidyRecord(record: JsonRecord): JsonRecord {
  const tidied: JsonRecord = {};
  for (const [key, value] of Object.entries(record)) {
    const kept = tidyField(value);
    if (kept !== undefined) tidied[key] = kept;
  }
  return tidied;
}

/** What one field holds once the leftovers are gone, or `undefined` if it holds nothing. */
function tidyField(value: Json): Json | undefined {
  if (value === null) return undefined;
  if (typeof value === 'string') return isBlank(value) ? undefined : value;
  // A row of a list keeps its place even when it is empty, so a complaint about
  // the third row is about the third row the person sees.
  if (Array.isArray(value)) return value.map((item) => (isRecord(item) ? tidyItem(item) : item));
  if (isRecord(value)) {
    if (value.type === 'doc') return tidyRichText(value);
    const inner = tidyRecord(value);
    // A button nobody gave a label or a link is no button.
    return Object.keys(inner).length === 0 ? undefined : inner;
  }
  return value;
}

const tidyItem = (item: JsonRecord): JsonRecord =>
  item.type === 'doc' ? (tidyRichText(item) ?? {}) : tidyRecord(item);

const emptyToNull = (value: string | null): string | null =>
  value === null || isBlank(value) ? null : value;

/** What is wrong with a working copy, by place. `path` leads into the working copy as the editor holds it. */
export interface DraftIssue {
  path: (string | number)[];
  /**
   * `missing`, `too_long`, `too_few`, `too_many`, `invalid`, or one of the
   * vocabulary's own codes (`link_invalid`, `hero_not_first`, …). Never a sentence.
   */
  code: string;
}

export type FinishedDraft =
  { ok: true; document: PageDocument } | { ok: false; issues: DraftIssue[] };

const OWN_CODE = /^[a-z][a-z0-9_]*$/;

function valueAt(root: unknown, path: readonly PropertyKey[]): unknown {
  let value = root;
  for (const key of path) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
}

function codeOf(issue: z.core.$ZodIssue, candidate: unknown): string {
  if (valueAt(candidate, issue.path) === undefined) return 'missing';
  if (OWN_CODE.test(issue.message)) return issue.message;
  if (issue.code === 'too_small') return issue.origin === 'string' ? 'missing' : 'too_few';
  if (issue.code === 'too_big') return issue.origin === 'string' ? 'too_long' : 'too_many';
  return 'invalid';
}

/**
 * Turns a working copy into a page, or says what is still missing. The result
 * is what a version holds and what the one renderer draws.
 */
export function finishDraft(draft: DraftDocument): FinishedDraft {
  const candidate = {
    title: draft.title,
    seoTitle: emptyToNull(draft.seoTitle),
    seoDescription: emptyToNull(draft.seoDescription),
    blocks: draft.blocks.map(tidyRecord),
  };
  const parsed = pageDocumentSchema.safeParse(candidate);
  if (parsed.success) return { ok: true, document: parsed.data };

  const seen = new Set<string>();
  const issues: DraftIssue[] = [];
  for (const issue of parsed.error.issues) {
    const path = issue.path.filter((key) => typeof key !== 'symbol');
    const found = { path, code: codeOf(issue, candidate) };
    const key = JSON.stringify(found);
    // One field can break two rules at once. It is named once per kind of complaint.
    if (!seen.has(key)) issues.push(found);
    seen.add(key);
  }
  return { ok: false, issues };
}

function changedAt(
  node: Json | undefined,
  path: readonly (string | number)[],
  change: (current: Json | undefined) => Json | undefined,
): Json | undefined {
  const [key, ...rest] = path;
  if (key === undefined) return change(node);
  if (typeof key === 'number') {
    // A row that is no longer there: nothing changes, rather than a row appearing from nowhere.
    if (!Array.isArray(node) || key < 0 || key >= node.length) return node;
    const next = changedAt(node[key], rest, change);
    return node.map((item, at) => (at === key ? (next ?? {}) : item));
  }
  const record = isRecord(node) ? node : {};
  const next = changedAt(record[key], rest, change);
  if (next !== undefined) return { ...record, [key]: next };
  return Object.fromEntries(Object.entries(record).filter(([other]) => other !== key));
}

/**
 * A working copy with one place in it changed, and everything else as it was.
 * `path` leads to the place (`['blocks', 2, 'items', 0, 'title']`), and `change`
 * is given what stands there now. Answering `undefined` takes the value out of
 * its record.
 *
 * An editor makes every change through this, against the working copy as it is
 * at that moment, and never against a copy it was handed earlier. That is what
 * keeps a slow field from writing an old page back over newer typing.
 */
export function updateDraft(
  draft: DraftDocument,
  path: readonly (string | number)[],
  change: (current: Json | undefined) => Json | undefined,
): DraftDocument {
  const next = changedAt(draft, path, change);
  const record = isRecord(next) ? next : {};
  const text = (value: Json | undefined): string | null =>
    typeof value === 'string' ? value : null;
  return {
    title: text(record.title) ?? '',
    seoTitle: text(record.seoTitle),
    seoDescription: text(record.seoDescription),
    blocks: Array.isArray(record.blocks) ? record.blocks.filter(isRecord) : [],
  };
}

/**
 * A name for a block that is added to a page: its type, then a number where the
 * type is already there. The name is the block's anchor (`#faq`), so it reads as a word.
 */
export function nextBlockId(taken: readonly string[], type: string): string {
  if (!taken.includes(type)) return type;
  for (let number = 2; ; number += 1) {
    const candidate = `${type}-${number}`;
    if (!taken.includes(candidate)) return candidate;
  }
}
