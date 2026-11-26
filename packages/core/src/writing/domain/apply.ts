/**
 * Putting a draft into a page, and taking it out again (ADR 0061).
 *
 * Applying only ever adds. The draft's blocks are added to the working copy
 * where the person asked; the page's own fields are filled only where they are
 * empty; nothing the studio wrote changes, moves or goes. The editor makes the
 * change through `updateDraft` like any other, so the rules of ADR 0037 hold.
 *
 * Undo takes back what was applied and only that: a block still exactly as it
 * was added goes, one the person has changed since stays. Pure rules only.
 */
import { MAX_BLOCKS } from '../../site/domain/document.ts';
import {
  draftDocumentSchema,
  nextBlockId,
  type DraftDocument,
  type DraftValue,
} from '../../site/domain/draft.ts';
import { WRITTEN_FIELDS, type Written, type WrittenBlock, type WrittenField } from './schemas.ts';

/** What applying added, kept with the draft so that Undo works after a reload too. */
export interface Applied {
  blocks: { id: string; block: WrittenBlock }[];
  fields: Partial<Record<WrittenField, string>>;
}

export type Application =
  | { ok: true; document: DraftDocument; applied: Applied; skipped: number }
  | { ok: false; code: 'too_many_blocks' | 'draft_too_large' | 'nothing_to_add' };

/** A value written out with its keys in order: the database may give them back in another. */
export function canonical(value: DraftValue | undefined): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

const isEmpty = (text: string | null): boolean => text === null || text.trim() === '';

/**
 * The page with the draft added. `after` is the number of blocks the draft
 * goes after (0: at the top); left out, it goes at the end. An opening (a
 * hero) goes first, and only where the page has none: a second one is skipped.
 */
export function applyWriting(
  document: DraftDocument,
  written: Written,
  after?: number,
): Application {
  const hasHero = document.blocks.some((block) => block.type === 'hero');
  const taken = document.blocks.map((block) => (typeof block.id === 'string' ? block.id : ''));
  const named = (block: WrittenBlock): { id: string; block: WrittenBlock } => {
    const type = typeof block.type === 'string' ? block.type : 'block';
    const id = nextBlockId(taken, type);
    taken.push(id);
    return { id, block };
  };

  const heroes = written.blocks.filter((block) => block.type === 'hero');
  const rest = written.blocks.filter((block) => block.type !== 'hero');
  const opening = hasHero ? [] : heroes.slice(0, 1).map(named);
  const added = rest.map(named);
  const skipped = heroes.length - opening.length;

  // Nothing goes above the page's own opening: it stays the first block.
  const firstIsHero = document.blocks[0]?.type === 'hero';
  const lowest = firstIsHero ? 1 : 0;
  const at = Math.min(Math.max(after ?? document.blocks.length, lowest), document.blocks.length);
  const blockOf = ({ id, block }: { id: string; block: WrittenBlock }) => ({ ...block, id });
  const blocks = [
    ...opening.map(blockOf),
    ...document.blocks.slice(0, at),
    ...added.map(blockOf),
    ...document.blocks.slice(at),
  ];

  const fields: Partial<Record<WrittenField, string>> = {};
  const next: DraftDocument = { ...document, blocks };
  for (const field of WRITTEN_FIELDS) {
    const value = written.fields[field];
    if (value === undefined || value.trim() === '' || !isEmpty(document[field])) continue;
    next[field] = value;
    fields[field] = value;
  }

  const applied: Applied = { blocks: [...opening, ...added], fields };
  if (applied.blocks.length === 0 && Object.keys(fields).length === 0) {
    return { ok: false, code: 'nothing_to_add' };
  }
  if (blocks.length > MAX_BLOCKS) return { ok: false, code: 'too_many_blocks' };
  if (!draftDocumentSchema.safeParse(next).success) return { ok: false, code: 'draft_too_large' };
  return { ok: true, document: next, applied, skipped };
}

export interface Undone {
  document: DraftDocument;
  /** Blocks taken out. */
  removed: number;
  /** Blocks the person changed after they were added: they stay. */
  kept: number;
}

/** The page without what applying added, as far as it is still as it was added. */
export function undoWriting(document: DraftDocument, applied: Applied): Undone {
  const added = new Map(applied.blocks.map(({ id, block }) => [id, canonical({ ...block, id })]));
  let removed = 0;
  let kept = 0;
  const blocks = document.blocks.filter((block) => {
    const id = typeof block.id === 'string' ? block.id : '';
    const wanted = added.get(id);
    if (wanted === undefined) return true;
    if (canonical(block) === wanted) {
      removed += 1;
      return false;
    }
    kept += 1;
    return true;
  });
  const next: DraftDocument = { ...document, blocks };
  for (const field of WRITTEN_FIELDS) {
    const value = applied.fields[field];
    if (value === undefined || document[field] !== value) continue;
    if (field === 'title') next.title = '';
    else next[field] = null;
  }
  return { document: next, removed, kept };
}
