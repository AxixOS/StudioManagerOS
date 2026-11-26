/**
 * What a client sees of their own records in the portal (ADR 0053): issued
 * documents and bookings of one client. Part of `queries.portal`.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { appointments, documents } from '../schema/index.ts';
import { qualified } from './qualified.ts';

export interface ClientDocumentRow {
  kind: string;
  number: string | null;
  issueDate: string | null;
  dueDate: string | null;
  validUntil: string | null;
  grossMinor: number;
  currency: string;
  paidMinor: number;
  creditedMinor: number;
}

/** A client's issued invoices, quotes and credit notes, newest first. Drafts never. */
export async function documentsOfClient(
  tx: StudioTx,
  clientId: string,
): Promise<ClientDocumentRow[]> {
  return tx
    .select({
      kind: documents.kind,
      number: documents.number,
      issueDate: documents.issueDate,
      dueDate: documents.dueDate,
      validUntil: documents.validUntil,
      grossMinor: documents.grossMinor,
      currency: documents.currency,
      creditedMinor: sql<number>`(select coalesce(sum(n.gross_minor), 0)::int from documents n where n.studio_id = ${qualified(documents.studioId)} and n.corrects_id = ${qualified(documents.id)} and n.status = 'issued')`,
      paidMinor: sql<number>`(select coalesce(sum(p.amount_minor), 0)::int from payments p where p.studio_id = ${qualified(documents.studioId)} and p.document_id = ${qualified(documents.id)} and p.reversed_at is null) - (select coalesce(sum(r.amount_minor), 0)::int from refunds r where r.studio_id = ${qualified(documents.studioId)} and r.document_id = ${qualified(documents.id)} and r.status = 'succeeded')`,
    })
    .from(documents)
    .where(
      and(
        eq(documents.clientId, clientId),
        eq(documents.status, 'issued'),
        inArray(documents.kind, ['invoice', 'quote', 'credit_note']),
        isNull(documents.deletedAt),
      ),
    )
    .orderBy(desc(documents.issueDate), desc(documents.number))
    .limit(200);
}

export interface ClientBookingRow {
  title: string;
  startsAt: Date;
  endsAt: Date;
  status: string;
}

/** A client's bookings, in the order they happen. */
export async function bookingsOfClient(
  tx: StudioTx,
  clientId: string,
): Promise<ClientBookingRow[]> {
  return tx
    .select({
      title: appointments.title,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      status: appointments.status,
    })
    .from(appointments)
    .where(eq(appointments.clientId, clientId))
    .orderBy(asc(appointments.startsAt))
    .limit(200);
}
