import { and, asc, desc, eq, getTableColumns, isNotNull, isNull, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { qualified } from './qualified.ts';
import {
  documentCounters,
  documentFiles,
  documentLines,
  documentReminders,
  documents,
  invoiceSettings,
  payments,
  refunds,
  type DocumentKind,
  type TaxModeColumn,
} from '../schema/index.ts';

export type InvoiceSettings = typeof invoiceSettings.$inferSelect;
export type Document = typeof documents.$inferSelect;
export type DocumentLineRow = typeof documentLines.$inferSelect;
export type Payment = typeof payments.$inferSelect;

// ── Settings ────────────────────────────────────────────────────────────────

export async function findInvoiceSettings(tx: StudioTx): Promise<InvoiceSettings | undefined> {
  const rows = await tx.select().from(invoiceSettings).limit(1);
  return rows[0];
}

export interface InvoiceSettingsFields {
  country: string;
  taxMode: 'standard' | 'small_business';
  pricesIncludeTax: boolean;
  paymentTermsDays: number;
  accountHolder: string | null;
  iban: string | null;
  bic: string | null;
}

export async function saveInvoiceSettings(
  tx: StudioTx,
  studioId: string,
  fields: InvoiceSettingsFields,
  now: Date,
): Promise<InvoiceSettings> {
  const rows = await tx
    .insert(invoiceSettings)
    .values({ studioId, ...fields, updatedAt: now })
    .onConflictDoUpdate({
      target: invoiceSettings.studioId,
      set: { ...fields, updatedAt: now },
    })
    .returning();
  return rows[0] as InvoiceSettings;
}

/** Switches payment reminders on under a standing approval, or off with `null`. */
export async function setReminderApproval(
  tx: StudioTx,
  approvalId: string | null,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(invoiceSettings)
    .set({ remindersApprovalId: approvalId, updatedAt: now })
    .returning({ id: invoiceSettings.id });
  return rows.length > 0;
}

// ── Documents ───────────────────────────────────────────────────────────────

/** What a person sets on a draft. */
export interface DraftFields {
  clientId: string | null;
  locale: string;
  currency: string;
  taxMode: TaxModeColumn;
  pricesIncludeTax: boolean;
  discountMinor: number;
  showCompany: boolean;
  serviceFrom: string | null;
  serviceUntil: string | null;
  validUntil: string | null;
  note: string | null;
  grossMinor: number;
}

export interface LineFields {
  description: string;
  quantityMilli: number;
  unitPriceMinor: number;
  rateBp: number;
  discountMinor: number;
}

export async function insertDocument(
  tx: StudioTx,
  document: DraftFields & {
    studioId: string;
    kind: DocumentKind;
    appointmentId: string | null;
    correctsId: string | null;
    fromQuoteId: string | null;
    now: Date;
  },
): Promise<Document> {
  const { now, ...values } = document;
  const rows = await tx
    .insert(documents)
    .values({ ...values, createdAt: now, updatedAt: now })
    .returning();
  return rows[0] as Document;
}

export async function updateDraft(
  tx: StudioTx,
  id: string,
  fields: DraftFields,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(documents)
    .set({ ...fields, updatedAt: now })
    .where(and(eq(documents.id, id), eq(documents.status, 'draft'), isNull(documents.deletedAt)))
    .returning({ id: documents.id });
  return rows.length > 0;
}

/** A draft's lines, replaced as a whole. */
export async function replaceLines(
  tx: StudioTx,
  studioId: string,
  documentId: string,
  lines: readonly LineFields[],
): Promise<void> {
  await tx.delete(documentLines).where(eq(documentLines.documentId, documentId));
  if (lines.length === 0) return;
  await tx
    .insert(documentLines)
    .values(lines.map((line, index) => ({ ...line, studioId, documentId, position: index + 1 })));
}

export async function findDocument(
  tx: StudioTx,
  id: string,
  lock = false,
): Promise<Document | undefined> {
  const query = tx.select().from(documents).where(eq(documents.id, id));
  const rows = lock ? await query.for('update') : await query;
  return rows[0];
}

export async function linesOf(tx: StudioTx, documentId: string): Promise<DocumentLineRow[]> {
  return tx
    .select()
    .from(documentLines)
    .where(eq(documentLines.documentId, documentId))
    .orderBy(asc(documentLines.position));
}

/** A row of the list: the document, its client's name, and what was credited and paid on it. */
export interface DocumentRow extends Document {
  clientName: string | null;
  creditedMinor: number;
  paidMinor: number;
}

export async function documentRows(
  tx: StudioTx,
  kind: DocumentKind,
  removed: boolean,
): Promise<DocumentRow[]> {
  return tx
    .select({
      ...getTableColumns(documents),
      clientName: sql<
        string | null
      >`(select nullif(btrim(c.first_name || ' ' || c.last_name), '') from clients c where c.studio_id = ${qualified(documents.studioId)} and c.id = ${qualified(documents.clientId)})`,
      creditedMinor: sql<number>`(select coalesce(sum(n.gross_minor), 0)::int from documents n where n.studio_id = ${qualified(documents.studioId)} and n.corrects_id = ${qualified(documents.id)} and n.status = 'issued')`,
      paidMinor: sql<number>`(select coalesce(sum(p.amount_minor), 0)::int from payments p where p.studio_id = ${qualified(documents.studioId)} and p.document_id = ${qualified(documents.id)} and p.reversed_at is null) - (select coalesce(sum(r.amount_minor), 0)::int from refunds r where r.studio_id = ${qualified(documents.studioId)} and r.document_id = ${qualified(documents.id)} and r.status = 'succeeded')`,
    })
    .from(documents)
    .where(
      and(
        eq(documents.kind, kind),
        removed ? isNotNull(documents.deletedAt) : isNull(documents.deletedAt),
      ),
    )
    .orderBy(desc(documents.createdAt), desc(documents.id))
    .limit(500);
}

/** The credit notes made for an invoice, issued or not. */
export async function creditNotesOf(tx: StudioTx, invoiceId: string): Promise<Document[]> {
  return tx
    .select()
    .from(documents)
    .where(and(eq(documents.correctsId, invoiceId), isNull(documents.deletedAt)))
    .orderBy(asc(documents.createdAt), asc(documents.id));
}

export async function setDraftRemoved(
  tx: StudioTx,
  id: string,
  removedAt: Date | null,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(documents)
    .set({ deletedAt: removedAt, updatedAt: now })
    .where(and(eq(documents.id, id), eq(documents.status, 'draft')))
    .returning({ id: documents.id });
  return rows.length > 0;
}

/**
 * The next number of a series, gap-free: the counter row is created or raised
 * in this transaction and stays locked until it ends, so two issues never
 * share a number, and a rolled-back issue gives its number back.
 */
export async function nextSequence(
  tx: StudioTx,
  studioId: string,
  kind: DocumentKind,
  year: number,
): Promise<number> {
  const rows = await tx
    .insert(documentCounters)
    .values({ studioId, kind, year, last: 1 })
    .onConflictDoUpdate({
      target: [documentCounters.studioId, documentCounters.kind, documentCounters.year],
      set: { last: sql`${documentCounters.last} + 1` },
    })
    .returning({ last: documentCounters.last });
  return rows[0]?.last ?? 1;
}

/**
 * Makes a series go on after `atLeast`: a document numbered there already exists,
 * brought over from the old system (ADR 0062). A counter that is higher stays.
 */
export async function raiseSequence(
  tx: StudioTx,
  studioId: string,
  kind: DocumentKind,
  year: number,
  atLeast: number,
): Promise<void> {
  await tx
    .insert(documentCounters)
    .values({ studioId, kind, year, last: atLeast })
    .onConflictDoUpdate({
      target: [documentCounters.studioId, documentCounters.kind, documentCounters.year],
      set: { last: sql`greatest(${documentCounters.last}, ${atLeast})` },
    });
}

/** The document of a kind with a number, issued or not: a number stands once in a studio. */
export async function findDocumentByNumber(
  tx: StudioTx,
  kind: DocumentKind,
  number: string,
): Promise<Document | undefined> {
  const rows = await tx
    .select()
    .from(documents)
    .where(and(eq(documents.kind, kind), eq(documents.number, number)))
    .limit(1);
  return rows[0];
}

/** The last number given in a series, 0 before the first. Read only: it takes nothing. */
export async function lastSequence(
  tx: StudioTx,
  kind: DocumentKind,
  year: number,
): Promise<number> {
  const rows = await tx
    .select({ last: documentCounters.last })
    .from(documentCounters)
    .where(and(eq(documentCounters.kind, kind), eq(documentCounters.year, year)));
  return rows[0]?.last ?? 0;
}

/** Turns a draft into an issued document: once, and for good. */
export async function markIssued(
  tx: StudioTx,
  id: string,
  issued: {
    number: string;
    issuedAt: Date;
    issuedBy: string;
    issueDate: string;
    dueDate: string | null;
    snapshot: unknown;
    grossMinor: number;
  },
): Promise<boolean> {
  const rows = await tx
    .update(documents)
    .set({ status: 'issued', ...issued, updatedAt: issued.issuedAt })
    .where(and(eq(documents.id, id), eq(documents.status, 'draft'), isNull(documents.deletedAt)))
    .returning({ id: documents.id });
  return rows.length > 0;
}

/** What issued credit notes have taken off an invoice so far. */
export async function creditedOn(tx: StudioTx, invoiceId: string): Promise<number> {
  const rows = await tx
    .select({ total: sql<number>`coalesce(sum(${documents.grossMinor}), 0)::int` })
    .from(documents)
    .where(
      and(
        eq(documents.correctsId, invoiceId),
        eq(documents.kind, 'credit_note'),
        eq(documents.status, 'issued'),
      ),
    );
  return rows[0]?.total ?? 0;
}

// ── Payments ────────────────────────────────────────────────────────────────

export async function insertPayment(
  tx: StudioTx,
  payment: typeof payments.$inferInsert,
): Promise<Payment> {
  const rows = await tx.insert(payments).values(payment).returning();
  return rows[0] as Payment;
}

export async function paymentsOf(tx: StudioTx, documentId: string): Promise<Payment[]> {
  return tx
    .select()
    .from(payments)
    .where(eq(payments.documentId, documentId))
    .orderBy(asc(payments.receivedOn), asc(payments.createdAt));
}

export async function reversePayment(tx: StudioTx, id: string, now: Date): Promise<boolean> {
  const rows = await tx
    .update(payments)
    .set({ reversedAt: now })
    .where(and(eq(payments.id, id), isNull(payments.reversedAt)))
    .returning({ id: payments.id });
  return rows.length > 0;
}

/** What has been paid on an invoice and not reversed, less what was refunded through Stripe. */
export async function paidOn(tx: StudioTx, documentId: string): Promise<number> {
  const rows = await tx
    .select({ total: sql<number>`coalesce(sum(${payments.amountMinor}), 0)::int` })
    .from(payments)
    .where(and(eq(payments.documentId, documentId), isNull(payments.reversedAt)));
  const refunded = await tx
    .select({ total: sql<number>`coalesce(sum(${refunds.amountMinor}), 0)::int` })
    .from(refunds)
    .where(and(eq(refunds.documentId, documentId), eq(refunds.status, 'succeeded')));
  return (rows[0]?.total ?? 0) - (refunded[0]?.total ?? 0);
}

// ── Files and reminders ─────────────────────────────────────────────────────

export async function findDocumentFile(tx: StudioTx, documentId: string) {
  const rows = await tx
    .select()
    .from(documentFiles)
    .where(eq(documentFiles.documentId, documentId))
    .limit(1);
  return rows[0];
}

/** Records the archived PDF once; a second attempt for the same document changes nothing. */
export async function recordDocumentFile(
  tx: StudioTx,
  file: {
    studioId: string;
    documentId: string;
    storageKey: string;
    sha256: string;
    sizeBytes: number;
    madeAt: Date;
  },
): Promise<boolean> {
  const rows = await tx
    .insert(documentFiles)
    .values(file)
    .onConflictDoNothing({ target: documentFiles.documentId })
    .returning({ id: documentFiles.id });
  return rows.length > 0;
}

export async function remindersOf(tx: StudioTx, documentId: string) {
  return tx
    .select()
    .from(documentReminders)
    .where(eq(documentReminders.documentId, documentId))
    .orderBy(asc(documentReminders.stage));
}

/** Records that a stage was sent; `false` when it was already, so nothing is sent twice. */
export async function recordReminder(
  tx: StudioTx,
  reminder: {
    studioId: string;
    documentId: string;
    stage: number;
    balanceMinor: number;
    sentAt: Date;
  },
): Promise<boolean> {
  const rows = await tx
    .insert(documentReminders)
    .values(reminder)
    .onConflictDoNothing({ target: [documentReminders.documentId, documentReminders.stage] })
    .returning({ id: documentReminders.id });
  return rows.length > 0;
}

/** Issued invoices that are due by `dueBy`: the candidates for a reminder. */
export async function issuedInvoicesDueBy(tx: StudioTx, dueBy: string): Promise<Document[]> {
  return tx
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.kind, 'invoice'),
        eq(documents.status, 'issued'),
        isNotNull(documents.dueDate),
        sql`${documents.dueDate} <= ${dueBy}::date`,
      ),
    );
}
