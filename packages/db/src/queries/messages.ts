/**
 * Studio email (ADR 0059): templates, sequences with their enrollments and
 * sends, reply addresses, the clients' threads, and sending domains.
 */
import { and, asc, desc, eq, isNull, lte, ne, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  appointments,
  clientMessages,
  clients,
  documents,
  emailTemplates,
  mailAddresses,
  sendingDomains,
  sequenceEnrollments,
  sequences,
  sequenceSends,
} from '../schema/index.ts';

export type EmailTemplate = typeof emailTemplates.$inferSelect;
export type Sequence = typeof sequences.$inferSelect;
export type SequenceEnrollment = typeof sequenceEnrollments.$inferSelect;
export type SequenceSend = typeof sequenceSends.$inferSelect;
export type ClientMessage = typeof clientMessages.$inferSelect;
export type SendingDomain = typeof sendingDomains.$inferSelect;

// ── Templates ───────────────────────────────────────────────────────────────

export async function insertTemplate(
  tx: StudioTx,
  template: typeof emailTemplates.$inferInsert,
): Promise<EmailTemplate> {
  const rows = await tx.insert(emailTemplates).values(template).returning();
  return rows[0] as EmailTemplate;
}

export async function findTemplate(tx: StudioTx, id: string): Promise<EmailTemplate | undefined> {
  const rows = await tx.select().from(emailTemplates).where(eq(emailTemplates.id, id)).limit(1);
  return rows[0];
}

export async function listTemplates(
  tx: StudioTx,
  { archived }: { archived: boolean },
): Promise<EmailTemplate[]> {
  return tx
    .select()
    .from(emailTemplates)
    .where(archived ? undefined : isNull(emailTemplates.archivedAt))
    .orderBy(asc(emailTemplates.name), asc(emailTemplates.id));
}

export async function updateTemplate(
  tx: StudioTx,
  id: string,
  change: Partial<
    Pick<EmailTemplate, 'name' | 'locale' | 'kind' | 'subject' | 'body' | 'archivedAt'>
  >,
  now: Date,
): Promise<void> {
  await tx
    .update(emailTemplates)
    .set({ ...change, updatedAt: now })
    .where(eq(emailTemplates.id, id));
}

// ── Sequences ───────────────────────────────────────────────────────────────

export async function insertSequence(
  tx: StudioTx,
  sequence: typeof sequences.$inferInsert,
): Promise<Sequence> {
  const rows = await tx.insert(sequences).values(sequence).returning();
  return rows[0] as Sequence;
}

export async function findSequence(tx: StudioTx, id: string): Promise<Sequence | undefined> {
  const rows = await tx.select().from(sequences).where(eq(sequences.id, id)).limit(1);
  return rows[0];
}

export async function lockSequence(tx: StudioTx, id: string): Promise<Sequence | undefined> {
  const rows = await tx.select().from(sequences).where(eq(sequences.id, id)).limit(1).for('update');
  return rows[0];
}

export async function listSequences(tx: StudioTx): Promise<Sequence[]> {
  return tx
    .select()
    .from(sequences)
    .where(isNull(sequences.archivedAt))
    .orderBy(asc(sequences.name), asc(sequences.id));
}

export async function updateSequence(
  tx: StudioTx,
  id: string,
  change: Partial<
    Pick<Sequence, 'name' | 'steps' | 'enabledApprovalId' | 'enabledAt' | 'archivedAt'>
  >,
  now: Date,
): Promise<void> {
  await tx
    .update(sequences)
    .set({ ...change, updatedAt: now })
    .where(eq(sequences.id, id));
}

/** The switched-on sequences of a trigger. */
export async function enabledSequencesFor(
  tx: StudioTx,
  trigger: Sequence['trigger'],
): Promise<Sequence[]> {
  return tx
    .select()
    .from(sequences)
    .where(
      and(
        eq(sequences.trigger, trigger),
        isNull(sequences.archivedAt),
        sql`${sequences.enabledApprovalId} is not null`,
      ),
    )
    .orderBy(asc(sequences.id));
}

// ── Enrollments and sends ───────────────────────────────────────────────────

/** Enrolls once per sequence and trigger: `undefined` when it was enrolled already. */
export async function insertEnrollment(
  tx: StudioTx,
  enrollment: typeof sequenceEnrollments.$inferInsert,
): Promise<SequenceEnrollment | undefined> {
  const rows = await tx
    .insert(sequenceEnrollments)
    .values(enrollment)
    .onConflictDoNothing({
      target: [
        sequenceEnrollments.studioId,
        sequenceEnrollments.sequenceId,
        sequenceEnrollments.triggerKey,
      ],
    })
    .returning();
  return rows[0];
}

export async function findEnrollment(
  tx: StudioTx,
  id: string,
): Promise<SequenceEnrollment | undefined> {
  const rows = await tx
    .select()
    .from(sequenceEnrollments)
    .where(eq(sequenceEnrollments.id, id))
    .limit(1);
  return rows[0];
}

export async function insertSends(
  tx: StudioTx,
  sends: (typeof sequenceSends.$inferInsert)[],
): Promise<SequenceSend[]> {
  if (sends.length === 0) return [];
  return tx.insert(sequenceSends).values(sends).returning();
}

/** The same send, locked: for its delivery. */
export async function lockSend(tx: StudioTx, id: string): Promise<SequenceSend | undefined> {
  const rows = await tx
    .select()
    .from(sequenceSends)
    .where(eq(sequenceSends.id, id))
    .limit(1)
    .for('update');
  return rows[0];
}

export async function findSend(tx: StudioTx, id: string): Promise<SequenceSend | undefined> {
  const rows = await tx.select().from(sequenceSends).where(eq(sequenceSends.id, id)).limit(1);
  return rows[0];
}

export async function settleSend(
  tx: StudioTx,
  id: string,
  outcome: string,
  now: Date,
): Promise<void> {
  await tx
    .update(sequenceSends)
    .set({ outcome, settledAt: now })
    .where(and(eq(sequenceSends.id, id), isNull(sequenceSends.settledAt)));
}

export async function keepUnsubscribeHash(
  tx: StudioTx,
  id: string,
  tokenHash: string,
): Promise<void> {
  await tx
    .update(sequenceSends)
    .set({ unsubscribeTokenHash: tokenHash })
    .where(and(eq(sequenceSends.id, id), isNull(sequenceSends.unsubscribeTokenHash)));
}

/** Sends due by `now` and not settled, oldest first: for the sweep. */
export async function dueSends(tx: StudioTx, now: Date, limit = 200): Promise<SequenceSend[]> {
  return tx
    .select()
    .from(sequenceSends)
    .where(and(isNull(sequenceSends.settledAt), lte(sequenceSends.dueAt, now)))
    .orderBy(asc(sequenceSends.dueAt))
    .limit(limit);
}

export async function sendByUnsubscribeHash(
  tx: StudioTx,
  tokenHash: string,
): Promise<SequenceSend | undefined> {
  const rows = await tx
    .select()
    .from(sequenceSends)
    .where(eq(sequenceSends.unsubscribeTokenHash, tokenHash))
    .limit(1);
  return rows[0];
}

/** What a sequence sent and plans to send, newest first, with whom it is for. */
export async function sendsOfSequence(tx: StudioTx, sequenceId: string, limit = 100) {
  return tx
    .select({
      id: sequenceSends.id,
      stepKey: sequenceSends.stepKey,
      dueAt: sequenceSends.dueAt,
      outcome: sequenceSends.outcome,
      settledAt: sequenceSends.settledAt,
      clientId: sequenceEnrollments.clientId,
      leadId: sequenceEnrollments.leadId,
    })
    .from(sequenceSends)
    .innerJoin(
      sequenceEnrollments,
      and(
        eq(sequenceEnrollments.studioId, sequenceSends.studioId),
        eq(sequenceEnrollments.id, sequenceSends.enrollmentId),
      ),
    )
    .where(eq(sequenceEnrollments.sequenceId, sequenceId))
    .orderBy(desc(sequenceSends.dueAt), desc(sequenceSends.id))
    .limit(limit);
}

// ── Clients and their threads ───────────────────────────────────────────────

/** A client who booked a session that stands, or was sent an invoice: an existing client. */
export async function isExistingClient(tx: StudioTx, clientId: string): Promise<boolean> {
  const booked = await tx
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.clientId, clientId), ne(appointments.status, 'cancelled')))
    .limit(1);
  if (booked.length > 0) return true;
  const invoiced = await tx
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.clientId, clientId),
        eq(documents.kind, 'invoice'),
        eq(documents.status, 'issued'),
      ),
    )
    .limit(1);
  return invoiced.length > 0;
}

export async function setMarketingOptOut(tx: StudioTx, clientId: string, now: Date): Promise<void> {
  await tx
    .update(clients)
    .set({ marketingOptOutAt: now })
    .where(and(eq(clients.id, clientId), isNull(clients.marketingOptOutAt)));
}

/** Keeps the hash of a client's reply token once. */
export async function keepMailAddress(
  tx: StudioTx,
  row: typeof mailAddresses.$inferInsert,
): Promise<void> {
  await tx
    .insert(mailAddresses)
    .values(row)
    .onConflictDoNothing({ target: [mailAddresses.studioId, mailAddresses.clientId] });
}

export async function clientOfToken(tx: StudioTx, tokenHash: string): Promise<string | undefined> {
  const rows = await tx
    .select({ clientId: mailAddresses.clientId })
    .from(mailAddresses)
    .where(eq(mailAddresses.tokenHash, tokenHash))
    .limit(1);
  return rows[0]?.clientId;
}

/** Keeps an email in a thread; a received one is kept once: `undefined` the second time. */
export async function insertMessage(
  tx: StudioTx,
  message: typeof clientMessages.$inferInsert,
): Promise<ClientMessage | undefined> {
  const rows = await tx
    .insert(clientMessages)
    .values(message)
    .onConflictDoNothing({ target: [clientMessages.studioId, clientMessages.providerId] })
    .returning();
  return rows[0];
}

export async function threadOf(
  tx: StudioTx,
  clientId: string,
  limit = 200,
): Promise<ClientMessage[]> {
  return tx
    .select()
    .from(clientMessages)
    .where(eq(clientMessages.clientId, clientId))
    .orderBy(asc(clientMessages.at), asc(clientMessages.id))
    .limit(limit);
}

/** What came in, newest first, with the name of the client it was filed for. */
export async function inbox(tx: StudioTx, limit = 100) {
  return tx
    .select({
      id: clientMessages.id,
      clientId: clientMessages.clientId,
      clientName: sql<string | null>`btrim(${clients.firstName} || ' ' || ${clients.lastName})`,
      fromAddress: clientMessages.fromAddress,
      subject: clientMessages.subject,
      text: clientMessages.text,
      at: clientMessages.at,
    })
    .from(clientMessages)
    .leftJoin(
      clients,
      and(eq(clients.studioId, clientMessages.studioId), eq(clients.id, clientMessages.clientId)),
    )
    .where(eq(clientMessages.direction, 'in'))
    .orderBy(desc(clientMessages.at), desc(clientMessages.id))
    .limit(limit);
}

// ── Sending domains ─────────────────────────────────────────────────────────

export async function insertDomain(
  tx: StudioTx,
  domain: typeof sendingDomains.$inferInsert,
): Promise<SendingDomain> {
  const rows = await tx.insert(sendingDomains).values(domain).returning();
  return rows[0] as SendingDomain;
}

/** The studio's sending domain, if it has one. */
export async function studioDomain(tx: StudioTx): Promise<SendingDomain | undefined> {
  const rows = await tx.select().from(sendingDomains).limit(1);
  return rows[0];
}

export async function updateDomain(
  tx: StudioTx,
  id: string,
  change: Partial<
    Pick<SendingDomain, 'providerId' | 'status' | 'records' | 'checkedAt' | 'verifiedAt'>
  >,
): Promise<void> {
  await tx.update(sendingDomains).set(change).where(eq(sendingDomains.id, id));
}
