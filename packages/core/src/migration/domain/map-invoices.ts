/**
 * The old system's invoices with their lines and payments, as the inserts of
 * this one take them (ADR 0062). An issued invoice keeps its old number and is
 * frozen as a snapshot like one issued here; its totals are this system's
 * `computeTotals`, and where they do not come to what the old invoice said, it
 * is not brought over: an invoice is the one document whose sum must not be
 * guessed. Pure code.
 */
import { z } from 'zod';
import {
  buildSnapshot,
  type DocumentSnapshot,
  type SnapshotParty,
} from '../../invoicing/domain/snapshot.ts';
import {
  computeTotals,
  TotalsError,
  type DocumentLine,
  type Totals,
} from '../../invoicing/domain/totals.ts';
import {
  basisPointsOf,
  day,
  decimal,
  instant,
  milliOf,
  minorOf,
  oldId,
  parseRow,
  required,
  skip,
  text,
  type MapContext,
  type Mapped,
} from './map-shared.ts';

const oldItem = z.object({
  id: oldId,
  description: required,
  quantity: decimal.nullish(),
  unit_price: decimal,
  tax_rate: decimal.nullish(),
  sort_order: z.number().int().nullish(),
});

const oldPayment = z.object({
  id: oldId,
  amount: decimal,
  payment_method: text,
  payment_reference: text,
  payment_date: day,
  created_at: instant.nullish(),
});

/** An old invoice with its lines (`crm_invoice_items`) and payments (`crm_invoice_payments`), joined by the reader. */
const oldInvoice = z.object({
  id: oldId,
  invoice_number: required,
  client_id: oldId,
  issue_date: day,
  due_date: day.nullish(),
  subtotal: decimal,
  tax_amount: decimal.nullish(),
  discount_amount: decimal.nullish(),
  total: decimal,
  currency: text,
  status: text,
  document_type: text,
  notes: text,
  terms_and_conditions: text,
  footer_text: text,
  show_company: z.boolean().nullish(),
  created_at: instant.nullish(),
  items: z.array(oldItem),
  payments: z.array(oldPayment).default([]),
});

/** `queries.invoicing.insertDocument` without the studio, the client's new id and the links. */
export interface InvoiceValue {
  kind: 'invoice' | 'quote';
  status: 'draft' | 'issued';
  clientId: null;
  appointmentId: null;
  correctsId: null;
  fromQuoteId: null;
  locale: 'de' | 'en';
  currency: string;
  taxMode: 'standard';
  pricesIncludeTax: boolean;
  discountMinor: number;
  showCompany: boolean;
  serviceFrom: null;
  serviceUntil: null;
  validUntil: string | null;
  note: string | null;
  /** The old number for an issued document; `null` for a draft, which has none here. */
  number: string | null;
  issueDate: string | null;
  dueDate: string | null;
  /** When it was issued: the old row's creation, or its date. `null` for a draft. */
  issuedAt: Date | null;
  grossMinor: number;
  now: Date | null;
}

/** `queries.invoicing.insertPayment` without the studio and the document's new id. */
export interface InvoicePaymentValue {
  amountMinor: number;
  currency: string;
  /** Money received by the old system, whatever way it came: recorded here by hand. */
  source: 'manual';
  method: string;
  reference: string | null;
  receivedOn: string;
  createdAt: Date | undefined;
}

export interface InvoiceNeeds {
  clientOldId: string;
  lines: DocumentLine[];
  totals: Totals;
  payments: InvoicePaymentValue[];
  /** Who issued it, for `issuedBy` and each payment's `recordedBy`: the import's actor. */
  issuedBy: 'import_actor';
  /** The snapshot needs the studio and the client as they are: see `invoiceSnapshot`. */
  snapshot: 'seller_and_buyer';
  /** The old status, kept for the import's report: "cancelled" was still issued. */
  oldStatus: string | null;
}

/** How far the old total may be from this system's, in minor units: one per line, for rounding. */
const tolerance = (lines: number): number => Math.max(1, lines);

function linesOf(
  items: z.infer<typeof oldItem>[],
  currency: string,
): DocumentLine[] | { code: string } {
  const lines: DocumentLine[] = [];
  for (const item of [...items].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))) {
    const quantityMilli = item.quantity == null ? 1000 : milliOf(item.quantity);
    const unitPriceMinor = minorOf(item.unit_price, currency);
    const rateBp = item.tax_rate == null ? 0 : basisPointsOf(item.tax_rate);
    if (quantityMilli === undefined || quantityMilli < 1) return { code: 'quantity_invalid' };
    if (unitPriceMinor === undefined || unitPriceMinor < 0) return { code: 'price_invalid' };
    if (rateBp === undefined) return { code: 'rate_invalid' };
    lines.push({
      description: item.description,
      quantityMilli,
      unitPriceMinor,
      rateBp,
      discountMinor: 0,
    });
  }
  return lines;
}

/**
 * The totals that come to the old invoice's own: with prices before tax, as
 * the old system wrote its lines, or with tax included where only that fits.
 */
function matchingTotals(
  lines: DocumentLine[],
  discountMinor: number,
  totalMinor: number,
): { totals: Totals; pricesIncludeTax: boolean } | undefined {
  for (const pricesIncludeTax of [false, true]) {
    try {
      const totals = computeTotals({ lines, discountMinor, pricesIncludeTax, taxMode: 'standard' });
      if (Math.abs(totals.grossMinor - totalMinor) <= tolerance(lines.length)) {
        return { totals, pricesIncludeTax };
      }
    } catch (error) {
      if (!(error instanceof TotalsError)) throw error;
    }
  }
  return undefined;
}

export function mapInvoice(
  row: Record<string, unknown>,
  context: MapContext,
): Mapped<InvoiceValue, InvoiceNeeds> {
  const parsed = parseRow(oldInvoice, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  const type = (old.document_type ?? 'invoice').toLowerCase();
  // A correction here always names the invoice it corrects; the old system's did not.
  if (/credit|gutschrift|storno|correction/.test(type)) return skip('credit_note_without_original');
  const kind = /quote|angebot|estimate/.test(type) ? 'quote' : 'invoice';
  const currency = (old.currency ?? context.currency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return skip('currency_invalid');
  if (old.items.length === 0) return skip('no_lines');
  const lines = linesOf(old.items, currency);
  if (!Array.isArray(lines)) return skip(lines.code);
  const discountMinor = old.discount_amount == null ? 0 : minorOf(old.discount_amount, currency);
  const totalMinor = minorOf(old.total, currency);
  if (discountMinor === undefined || discountMinor < 0 || totalMinor === undefined) {
    return skip('amount_invalid');
  }
  const matched = matchingTotals(lines, discountMinor, totalMinor);
  if (matched === undefined) return skip('totals_differ');

  const payments: InvoicePaymentValue[] = [];
  for (const payment of old.payments) {
    const amountMinor = minorOf(payment.amount, currency);
    if (amountMinor === undefined) return skip('payment_invalid');
    // A payment of nothing was nothing received.
    if (amountMinor <= 0) continue;
    payments.push({
      amountMinor,
      currency,
      source: 'manual',
      method: payment.payment_method ?? 'bank transfer',
      reference: payment.payment_reference,
      receivedOn: payment.payment_date,
      createdAt: payment.created_at ?? undefined,
    });
  }

  const issued = (old.status ?? 'draft').toLowerCase() !== 'draft';
  const note = [old.notes, old.terms_and_conditions, old.footer_text]
    .filter((part) => part !== null)
    .join('\n\n');
  return {
    ok: true,
    value: {
      kind,
      status: issued ? 'issued' : 'draft',
      clientId: null,
      appointmentId: null,
      correctsId: null,
      fromQuoteId: null,
      locale: context.locale,
      currency,
      taxMode: 'standard',
      pricesIncludeTax: matched.pricesIncludeTax,
      discountMinor,
      showCompany: old.show_company ?? true,
      serviceFrom: null,
      serviceUntil: null,
      validUntil: kind === 'quote' ? (old.due_date ?? null) : null,
      note: note === '' ? null : note,
      number: issued ? old.invoice_number : null,
      issueDate: issued ? old.issue_date : null,
      dueDate: issued && kind === 'invoice' ? (old.due_date ?? null) : null,
      issuedAt: issued ? (old.created_at ?? new Date(`${old.issue_date}T00:00:00Z`)) : null,
      grossMinor: matched.totals.grossMinor,
      now: old.created_at ?? null,
    },
    needs: {
      clientOldId: old.client_id,
      lines,
      totals: matched.totals,
      payments,
      issuedBy: 'import_actor',
      snapshot: 'seller_and_buyer',
      oldStatus: old.status,
    },
  };
}

/**
 * The snapshot of an issued old invoice, with the studio and the client the
 * command read. It carries no tax note and no account to pay into: the old
 * invoice said neither in a form this one can vouch for.
 */
export function invoiceSnapshot(
  value: InvoiceValue,
  needs: InvoiceNeeds,
  parties: { seller: SnapshotParty & { phone: string | null }; buyer: SnapshotParty },
): DocumentSnapshot {
  return buildSnapshot({
    kind: value.kind,
    number: value.number,
    locale: value.locale,
    currency: value.currency,
    issueDate: value.issueDate,
    dueDate: value.dueDate,
    validUntil: value.validUntil,
    serviceFrom: null,
    serviceUntil: null,
    corrects: null,
    seller: parties.seller,
    buyer: parties.buyer,
    lines: needs.lines,
    totals: needs.totals,
    pricesIncludeTax: value.pricesIncludeTax,
    discountMinor: value.discountMinor,
    taxMode: value.taxMode,
    taxNote: null,
    note: value.note,
    payment: null,
  });
}
