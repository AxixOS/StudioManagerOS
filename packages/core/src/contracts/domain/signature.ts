/**
 * A signature and what it signs (ADR 0058, plan decision 20: a simple
 * electronic signature).
 *
 * A drawn signature is kept as a path in a fixed 600×200 box, as the old system
 * learnt to keep it (inventory §7.1): a few hundred
 * characters that stay sharp at any size, where a picture of it would be cut
 * off by a column. It is refused when it is too long, never shortened, and the
 * one shape it may have (`M` and whole numbers) carries no markup into the
 * page that draws it. A typed signature is the name as typed.
 *
 * What a signature signs is the contract's content hash: SHA-256 over its
 * title, language and pieces, in one spelling. The executed PDF prints it, and
 * each signature keeps the hash it was given, so a contract that changed
 * between the two signatures is caught.
 *
 * Pure code.
 */
import { createHash } from 'node:crypto';
import type { ContractBlock } from './merge.ts';

export const SIGNATURE_BOX = { width: 600, height: 200 } as const;
export const MAX_DRAWN_CHARS = 3000;
export const MAX_TYPED_CHARS = 120;

/** The one shape a drawn signature has: strokes of whole-number points in the box. */
const DRAWN =
  /^(?:M\d{1,3},\d{1,3}(?: \d{1,3},\d{1,3})*)(?: M\d{1,3},\d{1,3}(?: \d{1,3},\d{1,3})*)*$/;

export type Signature = { method: 'drawn'; path: string } | { method: 'typed'; name: string };

export type SignatureProblem = 'signature_missing' | 'signature_too_long' | 'signature_unreadable';

/** Whether a drawn path is one: the shape, the length, and every point inside the box. */
export function drawnProblem(path: string): SignatureProblem | null {
  if (path.trim() === '') return 'signature_missing';
  if (path.length > MAX_DRAWN_CHARS) return 'signature_too_long';
  if (!DRAWN.test(path)) return 'signature_unreadable';
  const points = path.match(/\d+,\d+/g) ?? [];
  if (points.length < 2) return 'signature_missing';
  for (const point of points) {
    const [x, y] = point.split(',').map(Number);
    if ((x ?? 0) > SIGNATURE_BOX.width || (y ?? 0) > SIGNATURE_BOX.height) {
      return 'signature_unreadable';
    }
  }
  return null;
}

/** A typed name, brought onto one line. */
export const typedName = (typed: string): string => typed.replace(/\s+/g, ' ').trim();

export function typedProblem(typed: string): SignatureProblem | null {
  const name = typedName(typed);
  if (name.length < 2) return 'signature_missing';
  if (name.length > MAX_TYPED_CHARS) return 'signature_too_long';
  return null;
}

export const signatureProblem = (signature: Signature): SignatureProblem | null =>
  signature.method === 'drawn' ? drawnProblem(signature.path) : typedProblem(signature.name);

/** What a contract says, as it is hashed and signed. */
export type SignedContent = {
  title: string;
  locale: string;
  blocks: readonly ContractBlock[];
};

/** SHA-256 of a contract's content, in hex. The same content always gives the same hash. */
export function contentHash(content: SignedContent): string {
  const canonical = JSON.stringify({
    title: content.title,
    locale: content.locale,
    blocks: content.blocks.map((block) => [block.kind, block.text]),
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** SHA-256 of a file's bytes, in hex: the executed PDF's. */
export const bytesHash = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');
