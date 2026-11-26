/**
 * AI drafts for pages and their versions (ADR 0061). A version is written
 * once, by the jobs app: a settled version is never written again.
 */
import { and, count, desc, eq, gte, inArray, max, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { writingDrafts, writingVersions, type WritingKindValue } from '../schema/index.ts';

export type WritingDraft = typeof writingDrafts.$inferSelect;
export type WritingVersion = typeof writingVersions.$inferSelect;

export interface NewWritingDraft {
  studioId: string;
  pageId: string;
  kind: WritingKindValue;
  brief: string | null;
  sourcePageId: string | null;
  after: number | null;
  requestedBy: string;
}

export async function insertDraft(tx: StudioTx, draft: NewWritingDraft): Promise<WritingDraft> {
  const rows = await tx.insert(writingDrafts).values(draft).returning();
  return rows[0] as WritingDraft;
}

export async function findDraft(tx: StudioTx, draftId: string): Promise<WritingDraft | undefined> {
  const rows = await tx.select().from(writingDrafts).where(eq(writingDrafts.id, draftId));
  return rows[0];
}

/** A page's drafts, newest first. */
export async function draftsOfPage(
  tx: StudioTx,
  pageId: string,
  limit: number,
): Promise<WritingDraft[]> {
  return tx
    .select()
    .from(writingDrafts)
    .where(eq(writingDrafts.pageId, pageId))
    .orderBy(desc(writingDrafts.createdAt), desc(writingDrafts.id))
    .limit(limit);
}

/** The next version of a draft, waiting to be written. The draft row is locked meanwhile. */
export async function insertNextVersion(
  tx: StudioTx,
  studioId: string,
  draftId: string,
): Promise<WritingVersion> {
  await tx
    .select({ id: writingDrafts.id })
    .from(writingDrafts)
    .where(eq(writingDrafts.id, draftId))
    .for('update');
  const rows = await tx
    .select({ highest: max(writingVersions.number) })
    .from(writingVersions)
    .where(eq(writingVersions.draftId, draftId));
  const number = (rows[0]?.highest ?? 0) + 1;
  const inserted = await tx
    .insert(writingVersions)
    .values({ studioId, draftId, number })
    .returning();
  return inserted[0] as WritingVersion;
}

export async function findVersion(
  tx: StudioTx,
  versionId: string,
): Promise<WritingVersion | undefined> {
  const rows = await tx.select().from(writingVersions).where(eq(writingVersions.id, versionId));
  return rows[0];
}

/** The versions of some drafts, newest first within each. */
export async function versionsOf(
  tx: StudioTx,
  draftIds: readonly string[],
): Promise<WritingVersion[]> {
  if (draftIds.length === 0) return [];
  return tx
    .select()
    .from(writingVersions)
    .where(inArray(writingVersions.draftId, [...draftIds]))
    .orderBy(desc(writingVersions.number));
}

/** How many versions this studio asked for since a moment: the hourly limit. */
export async function versionsSince(tx: StudioTx, since: Date): Promise<number> {
  const rows = await tx
    .select({ total: count() })
    .from(writingVersions)
    .where(gte(writingVersions.createdAt, since));
  return rows[0]?.total ?? 0;
}

/** Keeps what the model is about to be given. Only while the version is still being written. */
export async function keepInput(tx: StudioTx, versionId: string, input: unknown): Promise<boolean> {
  const rows = await tx
    .update(writingVersions)
    .set({ input })
    .where(and(eq(writingVersions.id, versionId), eq(writingVersions.status, 'writing')))
    .returning({ id: writingVersions.id });
  return rows.length === 1;
}

export type Settlement =
  | { status: 'ready'; written: unknown; model: string | null }
  | { status: 'failed'; failure: string; problems: readonly string[]; model: string | null };

/** Settles a version once: ready with its draft, or failed with why. A settled version stays as it is. */
export async function settleVersion(
  tx: StudioTx,
  versionId: string,
  settlement: Settlement,
  now: Date,
): Promise<WritingVersion | undefined> {
  const rows = await tx
    .update(writingVersions)
    .set(
      settlement.status === 'ready'
        ? { status: 'ready', written: settlement.written, model: settlement.model, finishedAt: now }
        : {
            status: 'failed',
            failure: settlement.failure,
            problems: [...settlement.problems],
            model: settlement.model,
            finishedAt: now,
          },
    )
    .where(and(eq(writingVersions.id, versionId), eq(writingVersions.status, 'writing')))
    .returning();
  return rows[0];
}

/** Records which version was applied and what it added. Applying again replaces it. */
export async function markApplied(
  tx: StudioTx,
  draftId: string,
  version: number,
  applied: unknown,
  now: Date,
): Promise<void> {
  await tx
    .update(writingDrafts)
    .set({ appliedVersion: version, applied, appliedAt: now, undoneAt: null })
    .where(eq(writingDrafts.id, draftId));
}

export async function markUndone(tx: StudioTx, draftId: string, now: Date): Promise<void> {
  await tx
    .update(writingDrafts)
    .set({ undoneAt: now })
    .where(and(eq(writingDrafts.id, draftId), sql`${writingDrafts.appliedAt} is not null`));
}
