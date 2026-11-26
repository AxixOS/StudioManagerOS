/**
 * A studio's data written out, a client's data for their request, and a
 * client's erasure (ADR 0060). What leaves never carries a secret: a column
 * whose name speaks of a token, a hash, a key, a seal or a secret is left out.
 */
import { and, eq, getTableColumns, isNotNull, isNull, or, sql, type Table } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  appointments,
  bookingTypes,
  clientMessages,
  clients,
  companies,
  contracts,
  contractSignatures,
  contractTemplates,
  dataExports,
  documentLines,
  documents,
  emailTemplates,
  galleries,
  galleryPhotos,
  leadBlocks,
  leads,
  leadSources,
  pages,
  payments,
  portalSessions,
  portalViewers,
  questionnaireRequests,
  questionnaires,
  refunds,
  sequences,
  services,
  tasks,
  voucherOrders,
  voucherProducts,
  vouchers,
  writingDrafts,
  writingVersions,
} from '../schema/index.ts';

export type DataExport = typeof dataExports.$inferSelect;

export async function insertExport(
  tx: StudioTx,
  row: typeof dataExports.$inferInsert,
): Promise<DataExport> {
  const rows = await tx.insert(dataExports).values(row).returning();
  return rows[0] as DataExport;
}

export async function findExport(tx: StudioTx, id: string): Promise<DataExport | undefined> {
  const rows = await tx.select().from(dataExports).where(eq(dataExports.id, id)).limit(1);
  return rows[0];
}

export async function listExports(tx: StudioTx): Promise<DataExport[]> {
  return tx
    .select()
    .from(dataExports)
    .orderBy(sql`${dataExports.createdAt} desc`)
    .limit(20);
}

export async function settleExport(
  tx: StudioTx,
  id: string,
  change: Pick<DataExport, 'status' | 'objectKey' | 'byteSize' | 'readyAt' | 'expiresAt'>,
): Promise<void> {
  await tx
    .update(dataExports)
    .set(change)
    .where(and(eq(dataExports.id, id), eq(dataExports.status, 'building')));
}

// ── What leaves ─────────────────────────────────────────────────────────────

/** A column whose name says it holds something no export may carry. */
const SECRET = /token|hash|secret|seal|password|cipher|_key$|^key$|stripe/i;

/** Every row of a table this studio's transaction sees, without its secret columns. */
async function rowsOf(tx: StudioTx, table: Table): Promise<Record<string, unknown>[]> {
  const columns = Object.fromEntries(
    Object.entries(getTableColumns(table)).filter(([, column]) => !SECRET.test(column.name)),
  );
  return tx.select(columns).from(table);
}

/** The tables a studio's export holds, by the name it gives each in the file. */
const EXPORTED: Record<string, Table> = {
  clients,
  companies,
  leadSources,
  leads,
  leadBlocks,
  bookingTypes,
  appointments,
  services,
  documents,
  documentLines,
  payments,
  refunds,
  voucherProducts,
  voucherOrders,
  vouchers,
  galleries,
  galleryPhotos,
  contractTemplates,
  contracts,
  contractSignatures,
  questionnaires,
  questionnaireRequests,
  emailTemplates,
  sequences,
  clientMessages,
  tasks,
  pages,
  writingDrafts,
  writingVersions,
};

/** Every row of the studio, table by table: what its export file holds. */
export async function studioData(tx: StudioTx): Promise<Record<string, Record<string, unknown>[]>> {
  const data: Record<string, Record<string, unknown>[]> = {};
  for (const [name, table] of Object.entries(EXPORTED)) data[name] = await rowsOf(tx, table);
  return data;
}

/** Everything the studio keeps about one client, for their request to see it. */
export async function clientData(tx: StudioTx, clientId: string) {
  const strip = (row: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(row).filter(([name]) => !SECRET.test(name)));
  const client = await tx.select().from(clients).where(eq(clients.id, clientId)).limit(1);
  const theirLeads = await tx
    .select()
    .from(leads)
    .where(leadsOf(clientId, client[0]?.emailKey ?? null));
  return {
    client: client.map(strip),
    enquiries: theirLeads.map(strip),
    appointments: (
      await tx.select().from(appointments).where(eq(appointments.clientId, clientId))
    ).map(strip),
    documents: (await tx.select().from(documents).where(eq(documents.clientId, clientId))).map(
      strip,
    ),
    contracts: (await tx.select().from(contracts).where(eq(contracts.clientId, clientId))).map(
      strip,
    ),
    questionnaires: (
      await tx
        .select()
        .from(questionnaireRequests)
        .where(eq(questionnaireRequests.clientId, clientId))
    ).map(strip),
    emails: (
      await tx.select().from(clientMessages).where(eq(clientMessages.clientId, clientId))
    ).map(strip),
    tasks: (await tx.select().from(tasks).where(eq(tasks.clientId, clientId))).map(strip),
  };
}

/** A client's enquiries: those converted into them, and those sent from their address. */
const leadsOf = (clientId: string, emailKey: string | null) =>
  emailKey === null
    ? eq(leads.clientId, clientId)
    : or(eq(leads.clientId, clientId), eq(leads.emailKey, emailKey));

// ── Erasure ─────────────────────────────────────────────────────────────────

/** The client's galleries that are not removed: erasure waits until the studio removed them. */
export async function liveGalleriesOf(tx: StudioTx, clientId: string): Promise<number> {
  const rows = await tx
    .select({ id: galleries.id })
    .from(galleries)
    .where(and(eq(galleries.clientId, clientId), isNull(galleries.deletedAt)));
  return rows.length;
}

/**
 * Erases a client (ADR 0060): their row, their enquiries' words, their emails in the thread, their way into the portal, their
 * questionnaire answers, and their place on tasks. Issued documents, payments
 * and executed contracts stay: records the law keeps.
 */
export async function eraseClient(tx: StudioTx, clientId: string, now: Date): Promise<void> {
  const erased = (id: string) => `erased-${id}@erased.invalid`;
  // Read before the row forgets it: their enquiries are found by it too.
  const [before] = await tx
    .select({ emailKey: clients.emailKey })
    .from(clients)
    .where(eq(clients.id, clientId));
  await tx
    .update(clients)
    .set({
      firstName: 'Erased',
      lastName: 'client',
      email: null,
      emailKey: null,
      phone: null,
      phoneKey: null,
      street: null,
      postcode: null,
      city: null,
      country: null,
      notes: null,
      marketingOptOutAt: now,
      erasedAt: now,
      updatedAt: now,
    })
    .where(eq(clients.id, clientId));
  const theirLeads = await tx
    .select({ id: leads.id })
    .from(leads)
    .where(leadsOf(clientId, before?.emailKey ?? null));
  for (const lead of theirLeads) {
    await tx
      .update(leads)
      .set({
        name: 'Erased',
        email: erased(lead.id),
        emailKey: erased(lead.id),
        phone: null,
        companyName: null,
        message: null,
        updatedAt: now,
      })
      .where(eq(leads.id, lead.id));
  }
  await tx
    .update(clientMessages)
    .set({ fromAddress: 'erased', toAddress: 'erased', subject: '(erased)', text: '' })
    .where(eq(clientMessages.clientId, clientId));
  const viewers = await tx
    .select({ id: portalViewers.id })
    .from(portalViewers)
    .where(eq(portalViewers.clientId, clientId));
  for (const viewer of viewers) {
    await tx
      .update(portalViewers)
      .set({ email: erased(viewer.id), emailKey: erased(viewer.id) })
      .where(eq(portalViewers.id, viewer.id));
    await tx
      .update(portalSessions)
      .set({ endedAt: now })
      .where(and(eq(portalSessions.viewerId, viewer.id), isNull(portalSessions.endedAt)));
  }
  await tx
    .update(questionnaireRequests)
    .set({ answers: {} })
    .where(
      and(
        eq(questionnaireRequests.clientId, clientId),
        isNotNull(questionnaireRequests.answeredAt),
      ),
    );
  await tx
    .update(tasks)
    .set({ clientId: null, updatedAt: now })
    .where(eq(tasks.clientId, clientId));
}
