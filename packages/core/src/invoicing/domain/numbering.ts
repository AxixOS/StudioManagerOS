/**
 * How a document is numbered (plan decision 10, answered on 19 Nov 2026:
 * "2026-0001, fresh series"). One gap-free series per studio, kind of document
 * and year; the counter lives in the database and is taken in the same
 * transaction that issues the document. A studio that moves here starts a new
 * series; its old documents keep their old numbers.
 *
 * Pure code.
 */

export const DOCUMENT_KINDS = ['invoice', 'credit_note', 'quote'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/**
 * A credit note is a correction (Rechnungskorrektur), never a "Gutschrift":
 * in Austrian VAT law that word means an invoice the client writes (§ 11 Abs 7
 * UStG). Its series is K, a quote's is A (Angebot).
 */
export const NUMBER_PREFIX: Record<DocumentKind, string> = {
  invoice: '',
  credit_note: 'K-',
  quote: 'A-',
};

/** `2026-0001`, `K-2026-0001`, `A-2026-0012`; past 9999 the number simply grows. */
export function documentNumber(kind: DocumentKind, year: number, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) throw new Error('A sequence starts at 1.');
  return `${NUMBER_PREFIX[kind]}${String(year)}-${String(sequence).padStart(4, '0')}`;
}
