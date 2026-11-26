/**
 * Writing the old system's invoices and quotes, their lines and their
 * payments (ADR 0062). An issued one goes the way an invoice issued here does:
 * a draft with its lines, then issued once with its snapshot, under its old
 * number. Where that number is in this system's own format, the series goes on
 * after it, so no number is given twice.
 */
import { queries } from '@studio/db';
import type { SnapshotParty } from '../../invoicing/domain/snapshot.ts';
import { storedLegalProfile } from '../../site/commands/legal.ts';
import { invoiceSnapshot, type InvoiceNeeds, type InvoiceValue } from '../domain/map.ts';
import {
  importedBy,
  skipped,
  targetOf,
  type WriteContext,
  type Written,
} from './writers-shared.ts';

/** `2026-0001`, `K-2026-0001`, `A-2026-0001`: this system's numbers, by kind. */
const OWN_FORMAT = {
  invoice: /^(\d{4})-(\d{4,})$/,
  credit_note: /^K-(\d{4})-(\d{4,})$/,
  quote: /^A-(\d{4})-(\d{4,})$/,
} as const;

/** The studio as the seller: its legal profile where it has one, its name in any case. */
async function sellerOf(w: WriteContext): Promise<SnapshotParty & { phone: string | null }> {
  const profile = storedLegalProfile(await queries.site.findSiteSettings(w.ctx.tx));
  const studio = await queries.studios.currentStudio(w.ctx.tx, w.ctx.studioId);
  return {
    company: null,
    name: profile?.businessName ?? studio?.name ?? '',
    street: profile?.street ?? null,
    postcode: profile?.postcode ?? null,
    city: profile?.city ?? null,
    country: profile?.country ?? null,
    vatId: profile?.vatId ?? null,
    email: profile?.email ?? null,
    phone: profile?.phone ?? null,
  };
}

/** The imported client as the recipient, with their company first where the invoice showed it. */
async function buyerOf(
  w: WriteContext,
  clientId: string,
  showCompany: boolean,
): Promise<SnapshotParty> {
  const client = await queries.clients.findClient(w.ctx.tx, clientId);
  const company =
    client?.companyId == null
      ? undefined
      : await queries.clients.findCompany(w.ctx.tx, client.companyId);
  const shown = showCompany ? company : undefined;
  const place = shown?.street != null ? shown : client;
  return {
    company: shown?.name ?? null,
    name: client === undefined ? '' : `${client.firstName} ${client.lastName}`.trim(),
    street: place?.street ?? null,
    postcode: place?.postcode ?? null,
    city: place?.city ?? null,
    country: place?.country ?? null,
    vatId: shown?.vatId ?? null,
    email: client?.email ?? null,
  };
}

export async function writeInvoice(
  w: WriteContext,
  value: InvoiceValue,
  needs: InvoiceNeeds,
): Promise<Written> {
  const clientId = await targetOf(w, 'crm_clients', needs.clientOldId);
  if (clientId === undefined) return skipped('client_not_imported');
  if (
    value.number !== null &&
    (await queries.invoicing.findDocumentByNumber(w.ctx.tx, value.kind, value.number)) !== undefined
  ) {
    return skipped('number_taken');
  }
  const at = value.now ?? w.ctx.now;
  const document = await queries.invoicing.insertDocument(w.ctx.tx, {
    studioId: w.ctx.studioId,
    kind: value.kind,
    clientId,
    appointmentId: null,
    correctsId: null,
    fromQuoteId: null,
    locale: value.locale,
    currency: value.currency,
    taxMode: value.taxMode,
    pricesIncludeTax: value.pricesIncludeTax,
    discountMinor: value.discountMinor,
    showCompany: value.showCompany,
    serviceFrom: value.serviceFrom,
    serviceUntil: value.serviceUntil,
    validUntil: value.validUntil,
    note: value.note,
    grossMinor: value.grossMinor,
    now: at,
  });
  await queries.invoicing.replaceLines(w.ctx.tx, w.ctx.studioId, document.id, needs.lines);

  if (value.status === 'issued' && value.number !== null && value.issueDate !== null) {
    const snapshot = invoiceSnapshot(value, needs, {
      seller: await sellerOf(w),
      buyer: await buyerOf(w, clientId, value.showCompany),
    });
    const issued = await queries.invoicing.markIssued(w.ctx.tx, document.id, {
      number: value.number,
      issuedAt: value.issuedAt ?? at,
      issuedBy: importedBy(w),
      issueDate: value.issueDate,
      dueDate: value.dueDate,
      snapshot,
      grossMinor: snapshot.grossMinor,
    });
    if (!issued) throw new Error('An imported draft could not be issued.');
    const own = OWN_FORMAT[value.kind].exec(value.number);
    if (own !== null) {
      await queries.invoicing.raiseSequence(
        w.ctx.tx,
        w.ctx.studioId,
        value.kind,
        Number(own[1]),
        Number(own[2]),
      );
    }
    // Money is received against an invoice; a quote takes none.
    for (const payment of value.kind === 'invoice' ? needs.payments : []) {
      await queries.invoicing.insertPayment(w.ctx.tx, {
        ...payment,
        documentId: document.id,
        recordedBy: importedBy(w),
        studioId: w.ctx.studioId,
      });
    }
  }
  return { targetId: document.id };
}
