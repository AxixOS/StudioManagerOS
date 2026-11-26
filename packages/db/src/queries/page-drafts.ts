/**
 * A page's working copy: what somebody is typing into it right now (ADR 0037).
 * One row per page at most. It is rewritten in place, and every rewrite names
 * the revision it saw, so two people typing into the same page cannot silently
 * replace each other's work.
 */
import { and, eq } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { pageDrafts } from '../schema/index.ts';

export type PageDraft = typeof pageDrafts.$inferSelect;

export async function findPageDraft(tx: StudioTx, pageId: string): Promise<PageDraft | undefined> {
  const rows = await tx.select().from(pageDrafts).where(eq(pageDrafts.pageId, pageId));
  return rows[0];
}

/** The pages that have a working copy, for the admin's list. */
export async function listDraftedPageIds(tx: StudioTx): Promise<string[]> {
  const rows = await tx.select({ pageId: pageDrafts.pageId }).from(pageDrafts);
  return rows.map((row) => row.pageId);
}

export interface PageDraftWrite {
  studioId: string;
  pageId: string;
  document: unknown;
  updatedByType: string;
  updatedById: string;
  now: Date;
}

/** Starts a page's working copy at revision 1. A page that already has one raises a unique violation. */
export async function insertPageDraft(tx: StudioTx, write: PageDraftWrite): Promise<PageDraft> {
  const { now, ...values } = write;
  const rows = await tx
    .insert(pageDrafts)
    .values({ ...values, revision: 1, createdAt: now, updatedAt: now })
    .returning();
  return rows[0] as PageDraft;
}

/**
 * Rewrites a working copy that is still at `revision`, and counts it one up.
 * `undefined` when it has moved on or is gone: nothing was written.
 */
export async function rewritePageDraft(
  tx: StudioTx,
  write: Omit<PageDraftWrite, 'studioId'> & { revision: number },
): Promise<PageDraft | undefined> {
  const rows = await tx
    .update(pageDrafts)
    .set({
      revision: write.revision + 1,
      document: write.document,
      updatedByType: write.updatedByType,
      updatedById: write.updatedById,
      updatedAt: write.now,
    })
    .where(and(eq(pageDrafts.pageId, write.pageId), eq(pageDrafts.revision, write.revision)))
    .returning();
  return rows[0];
}

/** Removes a working copy that is still at `revision`. `false` when it has moved on or is gone. */
export async function deletePageDraft(
  tx: StudioTx,
  pageId: string,
  revision: number,
): Promise<boolean> {
  const rows = await tx
    .delete(pageDrafts)
    .where(and(eq(pageDrafts.pageId, pageId), eq(pageDrafts.revision, revision)))
    .returning({ id: pageDrafts.id });
  return rows.length > 0;
}
