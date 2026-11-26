/**
 * The rows the reports are computed from (ADR 0060): issued invoices and
 * credit notes with their snapshots, payments, refunds that succeeded,
 * enquiries and appointments. The figures themselves are pure functions in
 * the core; nothing is summed here.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { appointments, documents, leads, payments, refunds } from '../schema/index.ts';

export async function issuedDocuments(tx: StudioTx) {
  return tx
    .select({
      id: documents.id,
      kind: documents.kind,
      clientId: documents.clientId,
      correctsId: documents.correctsId,
      number: documents.number,
      issueDate: documents.issueDate,
      currency: documents.currency,
      grossMinor: documents.grossMinor,
      snapshot: documents.snapshot,
    })
    .from(documents)
    .where(
      and(
        eq(documents.status, 'issued'),
        inArray(documents.kind, ['invoice', 'credit_note']),
        isNull(documents.deletedAt),
      ),
    );
}

export async function allPayments(tx: StudioTx) {
  return tx
    .select({
      documentId: payments.documentId,
      clientId: documents.clientId,
      amountMinor: payments.amountMinor,
      currency: payments.currency,
      receivedOn: payments.receivedOn,
      reversedAt: payments.reversedAt,
    })
    .from(payments)
    .innerJoin(
      documents,
      and(eq(documents.studioId, payments.studioId), eq(documents.id, payments.documentId)),
    );
}

export async function succeededRefunds(tx: StudioTx) {
  return tx
    .select({
      documentId: refunds.documentId,
      clientId: documents.clientId,
      amountMinor: refunds.amountMinor,
      currency: refunds.currency,
      settledAt: refunds.settledAt,
    })
    .from(refunds)
    .leftJoin(
      documents,
      and(eq(documents.studioId, refunds.studioId), eq(documents.id, refunds.documentId)),
    )
    .where(eq(refunds.status, 'succeeded'));
}

export async function allEnquiries(tx: StudioTx) {
  return tx
    .select({ createdAt: leads.createdAt, sourceId: leads.leadSourceId, status: leads.status })
    .from(leads);
}

export async function allAppointments(tx: StudioTx) {
  return tx
    .select({ startsAt: appointments.startsAt, status: appointments.status })
    .from(appointments);
}
