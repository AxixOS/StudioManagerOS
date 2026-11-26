/**
 * What an issued document says, frozen (ADR 0008): the studio and the client
 * as they were, the lines, the breakdown per rate, the notes, the dates. The
 * one renderer (`packages/documents`) draws a document from this and from
 * nothing else, on screen and as the PDF, so what the client received is what
 * the studio sees years later.
 *
 * A draft is drawn from the same shape, built from the draft as it is now:
 * the preview is the document as it will be.
 *
 * Pure code.
 */
import { z } from 'zod';
import type { DocumentKind } from './numbering.ts';
import type { DocumentLine, TaxMode, Totals } from './totals.ts';

const partySchema = z.strictObject({
  /** The company on the recipient line, when the client has one and it is shown. */
  company: z.string().nullable(),
  name: z.string(),
  street: z.string().nullable(),
  postcode: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  vatId: z.string().nullable(),
  email: z.string().nullable(),
});

export const snapshotSchema = z.strictObject({
  /** The edition of this shape. A new field is a new edition; old snapshots stay readable. */
  edition: z.literal(1),
  kind: z.enum(['invoice', 'credit_note', 'quote']),
  /** `null` while it is a draft. */
  number: z.string().nullable(),
  locale: z.enum(['de', 'en']),
  currency: z.string(),
  issueDate: z.string().nullable(),
  dueDate: z.string().nullable(),
  validUntil: z.string().nullable(),
  serviceFrom: z.string().nullable(),
  serviceUntil: z.string().nullable(),
  /** For a credit note, the invoice it corrects. */
  corrects: z.strictObject({ number: z.string(), issueDate: z.string() }).nullable(),
  seller: partySchema.extend({ phone: z.string().nullable() }),
  buyer: partySchema,
  lines: z.array(
    z.strictObject({
      description: z.string(),
      quantityMilli: z.int(),
      unitPriceMinor: z.int(),
      rateBp: z.int(),
      discountMinor: z.int(),
      amountMinor: z.int(),
    }),
  ),
  pricesIncludeTax: z.boolean(),
  discountMinor: z.int(),
  taxMode: z.enum(['standard', 'small_business', 'reverse_charge']),
  rates: z.array(
    z.strictObject({ rateBp: z.int(), netMinor: z.int(), taxMinor: z.int(), grossMinor: z.int() }),
  ),
  netMinor: z.int(),
  taxMinor: z.int(),
  grossMinor: z.int(),
  /** The note where no VAT is charged, in the document's language, as it read then. */
  taxNote: z.string().nullable(),
  /** The studio's own words to the client. */
  note: z.string().nullable(),
  /** Where to pay, for an invoice. */
  payment: z
    .strictObject({ accountHolder: z.string(), iban: z.string(), bic: z.string().nullable() })
    .nullable(),
});
export type DocumentSnapshot = z.infer<typeof snapshotSchema>;
export type SnapshotParty = z.infer<typeof partySchema>;

export interface SnapshotInput {
  kind: DocumentKind;
  number: string | null;
  locale: 'de' | 'en';
  currency: string;
  issueDate: string | null;
  dueDate: string | null;
  validUntil: string | null;
  serviceFrom: string | null;
  serviceUntil: string | null;
  corrects: { number: string; issueDate: string } | null;
  seller: SnapshotParty & { phone: string | null };
  buyer: SnapshotParty;
  lines: readonly DocumentLine[];
  totals: Totals;
  pricesIncludeTax: boolean;
  discountMinor: number;
  taxMode: TaxMode;
  taxNote: string | null;
  note: string | null;
  payment: { accountHolder: string; iban: string; bic: string | null } | null;
}

/** The snapshot of a document as it is: validated, so nothing half-made is ever stored. */
export function buildSnapshot(input: SnapshotInput): DocumentSnapshot {
  return snapshotSchema.parse({
    edition: 1,
    kind: input.kind,
    number: input.number,
    locale: input.locale,
    currency: input.currency,
    issueDate: input.issueDate,
    dueDate: input.dueDate,
    validUntil: input.validUntil,
    serviceFrom: input.serviceFrom,
    serviceUntil: input.serviceUntil,
    corrects: input.corrects,
    seller: input.seller,
    buyer: input.buyer,
    lines: input.lines.map((line, index) => ({
      description: line.description,
      quantityMilli: line.quantityMilli,
      unitPriceMinor: line.unitPriceMinor,
      rateBp: line.rateBp,
      discountMinor: line.discountMinor,
      amountMinor: input.totals.lineAmounts[index] ?? 0,
    })),
    pricesIncludeTax: input.pricesIncludeTax,
    discountMinor: input.discountMinor,
    taxMode: input.taxMode,
    rates: input.totals.rates,
    netMinor: input.totals.netMinor,
    taxMinor: input.totals.taxMinor,
    grossMinor: input.totals.grossMinor,
    taxNote: input.taxNote,
    note: input.note,
    payment: input.payment,
  });
}
