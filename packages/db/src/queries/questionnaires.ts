/**
 * Questionnaires (ADR 0058): the studio's questionnaires, and the copies sent
 * to clients with their answers.
 */
import { and, asc, desc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { clients, questionnaireRequests, questionnaires } from '../schema/index.ts';
import type { StoredAnswers } from '../schema/index.ts';

export type Questionnaire = typeof questionnaires.$inferSelect;
export type QuestionnaireRequest = typeof questionnaireRequests.$inferSelect;

export async function insertQuestionnaire(
  tx: StudioTx,
  questionnaire: typeof questionnaires.$inferInsert,
): Promise<Questionnaire> {
  const rows = await tx.insert(questionnaires).values(questionnaire).returning();
  return rows[0] as Questionnaire;
}

export async function findQuestionnaire(
  tx: StudioTx,
  id: string,
): Promise<Questionnaire | undefined> {
  const rows = await tx.select().from(questionnaires).where(eq(questionnaires.id, id)).limit(1);
  return rows[0];
}

/** The studio's questionnaires, by title; archived ones only when asked for. */
export async function listQuestionnaires(
  tx: StudioTx,
  { archived }: { archived: boolean },
): Promise<Questionnaire[]> {
  return tx
    .select()
    .from(questionnaires)
    .where(archived ? undefined : isNull(questionnaires.archivedAt))
    .orderBy(asc(questionnaires.title), asc(questionnaires.id));
}

export async function updateQuestionnaire(
  tx: StudioTx,
  id: string,
  change: Partial<Pick<Questionnaire, 'title' | 'intro' | 'questions' | 'archivedAt'>>,
  now: Date,
): Promise<void> {
  await tx
    .update(questionnaires)
    .set({ ...change, updatedAt: now })
    .where(eq(questionnaires.id, id));
}

// ── Requests ────────────────────────────────────────────────────────────────

export async function insertRequest(
  tx: StudioTx,
  request: typeof questionnaireRequests.$inferInsert,
): Promise<QuestionnaireRequest> {
  const rows = await tx.insert(questionnaireRequests).values(request).returning();
  return rows[0] as QuestionnaireRequest;
}

export async function findRequest(
  tx: StudioTx,
  id: string,
): Promise<QuestionnaireRequest | undefined> {
  const rows = await tx
    .select()
    .from(questionnaireRequests)
    .where(eq(questionnaireRequests.id, id))
    .limit(1);
  return rows[0];
}

export async function findRequestByRef(
  tx: StudioTx,
  ref: string,
): Promise<QuestionnaireRequest | undefined> {
  const rows = await tx
    .select()
    .from(questionnaireRequests)
    .where(eq(questionnaireRequests.ref, ref))
    .limit(1);
  return rows[0];
}

/** The same request, locked: for the answers or the reminder. */
export async function lockRequest(
  tx: StudioTx,
  id: string,
): Promise<QuestionnaireRequest | undefined> {
  const rows = await tx
    .select()
    .from(questionnaireRequests)
    .where(eq(questionnaireRequests.id, id))
    .limit(1)
    .for('update');
  return rows[0];
}

export async function keepAnswers(
  tx: StudioTx,
  id: string,
  answers: StoredAnswers,
  now: Date,
): Promise<void> {
  await tx
    .update(questionnaireRequests)
    .set({ answers, answeredAt: now })
    .where(eq(questionnaireRequests.id, id));
}

export async function markReminded(tx: StudioTx, id: string, now: Date): Promise<void> {
  await tx
    .update(questionnaireRequests)
    .set({ remindedAt: now })
    .where(eq(questionnaireRequests.id, id));
}

export type RequestRow = Pick<
  QuestionnaireRequest,
  | 'id'
  | 'questionnaireId'
  | 'title'
  | 'clientId'
  | 'sentAt'
  | 'openUntil'
  | 'remindedAt'
  | 'answeredAt'
> & { clientName: string };

/** What was sent, newest first, with the client's name: of one questionnaire, or of one client. */
export async function listRequests(
  tx: StudioTx,
  of: { questionnaireId?: string; clientId?: string },
): Promise<RequestRow[]> {
  return tx
    .select({
      id: questionnaireRequests.id,
      questionnaireId: questionnaireRequests.questionnaireId,
      title: questionnaireRequests.title,
      clientId: questionnaireRequests.clientId,
      clientName: sql<string>`btrim(${clients.firstName} || ' ' || ${clients.lastName})`,
      sentAt: questionnaireRequests.sentAt,
      openUntil: questionnaireRequests.openUntil,
      remindedAt: questionnaireRequests.remindedAt,
      answeredAt: questionnaireRequests.answeredAt,
    })
    .from(questionnaireRequests)
    .innerJoin(
      clients,
      and(
        eq(clients.studioId, questionnaireRequests.studioId),
        eq(clients.id, questionnaireRequests.clientId),
      ),
    )
    .where(
      and(
        of.questionnaireId === undefined
          ? undefined
          : eq(questionnaireRequests.questionnaireId, of.questionnaireId),
        of.clientId === undefined ? undefined : eq(questionnaireRequests.clientId, of.clientId),
      ),
    )
    .orderBy(desc(questionnaireRequests.sentAt), desc(questionnaireRequests.id))
    .limit(500);
}

/** A client's requests, for the portal: newest first. */
export async function requestsOfClient(
  tx: StudioTx,
  clientId: string,
): Promise<QuestionnaireRequest[]> {
  return tx
    .select()
    .from(questionnaireRequests)
    .where(eq(questionnaireRequests.clientId, clientId))
    .orderBy(desc(questionnaireRequests.sentAt), desc(questionnaireRequests.id))
    .limit(100);
}

/** Requests nobody answered or reminded that close after `now` and by `remindsBefore`. */
export async function requestsToRemind(
  tx: StudioTx,
  { now, remindsBefore }: { now: Date; remindsBefore: Date },
): Promise<QuestionnaireRequest[]> {
  return tx
    .select()
    .from(questionnaireRequests)
    .where(
      and(
        isNull(questionnaireRequests.answeredAt),
        isNull(questionnaireRequests.remindedAt),
        gt(questionnaireRequests.openUntil, now),
        lte(questionnaireRequests.openUntil, remindsBefore),
      ),
    )
    .orderBy(asc(questionnaireRequests.openUntil))
    .limit(200);
}
