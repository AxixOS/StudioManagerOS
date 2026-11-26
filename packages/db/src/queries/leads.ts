import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, ne } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  formSends,
  leadBlocks,
  leads,
  type LeadBlockKind,
  type LeadCampaign,
  type LeadForm,
  type LeadStatus,
} from '../schema/index.ts';

export type Lead = typeof leads.$inferSelect;
export type LeadBlock = typeof leadBlocks.$inferSelect;

/** The lists a studio looks at: a status, or the ones two signals of spam met. */
export type LeadView = LeadStatus | 'suspect';

export interface NewLead {
  studioId: string;
  form: LeadForm;
  suspect: boolean;
  name: string;
  email: string;
  emailKey: string;
  phone: string | null;
  companyName: string | null;
  message: string | null;
  preferredDate: string | null;
  pagePath: string | null;
  campaign: LeadCampaign | null;
  leadSourceId: string | null;
  /** A time asked for and not yet booked, and its type (ADR 0057). Left out: none. */
  requestedStart?: Date | null;
  requestedTypeId?: string | null;
  createdByType: string;
  createdById: string;
  now: Date;
}

export async function insertLead(tx: StudioTx, lead: NewLead): Promise<Lead> {
  const { now, ...values } = lead;
  const rows = await tx
    .insert(leads)
    .values({ ...values, createdAt: now, updatedAt: now })
    .returning();
  return rows[0] as Lead;
}

export async function findLead(tx: StudioTx, leadId: string): Promise<Lead | undefined> {
  const rows = await tx.select().from(leads).where(eq(leads.id, leadId));
  return rows[0];
}

/** A lead locked for a change of status, so two people converting it at once make one client. */
export async function lockLead(tx: StudioTx, leadId: string): Promise<Lead | undefined> {
  const rows = await tx.select().from(leads).where(eq(leads.id, leadId)).for('update');
  return rows[0];
}

/** One of the studio's lists, newest first. Suspect leads are only in their own list. */
export async function listLeads(tx: StudioTx, view: LeadView, limit: number): Promise<Lead[]> {
  return tx
    .select()
    .from(leads)
    .where(
      view === 'suspect'
        ? and(eq(leads.suspect, true), ne(leads.status, 'archived'))
        : and(eq(leads.status, view), view === 'new' ? eq(leads.suspect, false) : undefined),
    )
    .orderBy(desc(leads.createdAt), desc(leads.id))
    .limit(limit);
}

/** How many leads each list holds. */
export async function countLeads(tx: StudioTx): Promise<Record<LeadView, number>> {
  const rows = await tx
    .select({
      status: leads.status,
      suspect: leads.suspect,
      n: count(),
    })
    .from(leads)
    .groupBy(leads.status, leads.suspect);
  const counts: Record<LeadView, number> = {
    new: 0,
    contacted: 0,
    converted: 0,
    archived: 0,
    suspect: 0,
  };
  for (const row of rows) {
    if (row.suspect && row.status !== 'archived') counts.suspect += row.n;
    if (!(row.suspect && row.status === 'new')) counts[row.status] += row.n;
  }
  return counts;
}

export async function updateLead(
  tx: StudioTx,
  leadId: string,
  change: Partial<
    Pick<
      Lead,
      | 'status'
      | 'suspect'
      | 'name'
      | 'email'
      | 'emailKey'
      | 'phone'
      | 'companyName'
      | 'leadSourceId'
      | 'clientId'
      | 'convertedAt'
    >
  >,
  now: Date,
): Promise<Lead | undefined> {
  const rows = await tx
    .update(leads)
    .set({ ...change, updatedAt: now })
    .where(eq(leads.id, leadId))
    .returning();
  return rows[0];
}

/** Whether this address handed in a form since the given moment; of one kind only, if named. */
export async function sentSince(
  tx: StudioTx,
  emailKey: string,
  since: Date,
  form?: LeadForm,
): Promise<boolean> {
  const rows = await tx
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.emailKey, emailKey),
        form === undefined ? ne(leads.form, 'manual') : eq(leads.form, form),
        gte(leads.createdAt, since),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** A client's enquiries, oldest first. */
export async function leadsOfClient(tx: StudioTx, clientId: string): Promise<Lead[]> {
  return tx.select().from(leads).where(eq(leads.clientId, clientId)).orderBy(asc(leads.createdAt));
}

/** Points these leads at another client. A merge and its undo use it. */
export async function moveLeads(tx: StudioTx, leadIds: string[], clientId: string): Promise<void> {
  if (leadIds.length === 0) return;
  await tx.update(leads).set({ clientId }).where(inArray(leads.id, leadIds));
}

// ── The block list ──────────────────────────────────────────────────────────

export async function listLeadBlocks(tx: StudioTx): Promise<LeadBlock[]> {
  return tx.select().from(leadBlocks).orderBy(asc(leadBlocks.kind), asc(leadBlocks.value));
}

/** Adds an entry, or nothing if it is there. */
export async function insertLeadBlock(
  tx: StudioTx,
  block: { studioId: string; kind: LeadBlockKind; value: string; now: Date },
): Promise<LeadBlock | undefined> {
  const rows = await tx
    .insert(leadBlocks)
    .values({
      studioId: block.studioId,
      kind: block.kind,
      value: block.value,
      createdAt: block.now,
    })
    .onConflictDoNothing()
    .returning();
  return rows[0];
}

export async function deleteLeadBlock(
  tx: StudioTx,
  blockId: string,
): Promise<LeadBlock | undefined> {
  const rows = await tx.delete(leadBlocks).where(eq(leadBlocks.id, blockId)).returning();
  return rows[0];
}

// ── Counting forms per sender ───────────────────────────────────────────────

/** How many forms this sender handed in since the given moment. */
export async function countFormSends(tx: StudioTx, sender: string, since: Date): Promise<number> {
  const rows = await tx
    .select({ n: count() })
    .from(formSends)
    .where(and(eq(formSends.sender, sender), gte(formSends.sentAt, since)));
  return rows[0]?.n ?? 0;
}

export async function insertFormSend(
  tx: StudioTx,
  send: { studioId: string; sender: string; now: Date },
): Promise<void> {
  await tx
    .insert(formSends)
    .values({ studioId: send.studioId, sender: send.sender, sentAt: send.now });
}

/** Forgets the count of every form handed in before the given moment. */
export async function forgetFormSends(tx: StudioTx, before: Date): Promise<number> {
  const rows = await tx
    .delete(formSends)
    .where(lt(formSends.sentAt, before))
    .returning({ id: formSends.id });
  return rows.length;
}

/** How many enquiries each client has: how much is attached to them, for choosing whom to keep. */
export async function leadCountsByClient(tx: StudioTx): Promise<Map<string, number>> {
  const rows = await tx
    .select({ clientId: leads.clientId, n: count() })
    .from(leads)
    .where(isNotNull(leads.clientId))
    .groupBy(leads.clientId);
  return new Map(rows.flatMap((row) => (row.clientId === null ? [] : [[row.clientId, row.n]])));
}
