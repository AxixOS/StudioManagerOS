/**
 * The client’s link to an invoice (ADR 0051): only the hash of its token is
 * kept, and a new send replaces it.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { documents, documentShares } from '../schema/index.ts';

export type DocumentShare = typeof documentShares.$inferSelect;

/** A send was approved: the link is made anew when the email goes out. */
export async function startShare(
  tx: StudioTx,
  input: { studioId: string; documentId: string; approvalId: string },
): Promise<DocumentShare> {
  const rows = await tx
    .insert(documentShares)
    .values({ ...input, tokenHash: null, sentAt: null })
    .onConflictDoUpdate({
      target: [documentShares.studioId, documentShares.documentId],
      set: { approvalId: input.approvalId, tokenHash: null, sentAt: null },
    })
    .returning();
  return rows[0] as DocumentShare;
}

export async function findShare(
  tx: StudioTx,
  documentId: string,
): Promise<DocumentShare | undefined> {
  const rows = await tx
    .select()
    .from(documentShares)
    .where(eq(documentShares.documentId, documentId))
    .limit(1);
  return rows[0];
}

export async function setShareToken(
  tx: StudioTx,
  shareId: string,
  tokenHash: string,
): Promise<boolean> {
  const rows = await tx
    .update(documentShares)
    .set({ tokenHash })
    .where(and(eq(documentShares.id, shareId), isNull(documentShares.sentAt)))
    .returning({ id: documentShares.id });
  return rows.length > 0;
}

export async function markShareSent(tx: StudioTx, shareId: string, now: Date): Promise<boolean> {
  const rows = await tx
    .update(documentShares)
    .set({ sentAt: now })
    .where(and(eq(documentShares.id, shareId), isNull(documentShares.sentAt)))
    .returning({ id: documentShares.id });
  return rows.length > 0;
}

/** The issued invoice a client's link opens, if it opens one. */
export async function documentByShareToken(
  tx: StudioTx,
  tokenHash: string,
): Promise<typeof documents.$inferSelect | undefined> {
  const rows = await tx
    .select({ document: documents })
    .from(documentShares)
    .innerJoin(
      documents,
      and(
        eq(documents.studioId, documentShares.studioId),
        eq(documents.id, documentShares.documentId),
      ),
    )
    .where(and(eq(documentShares.tokenHash, tokenHash), eq(documents.status, 'issued')))
    .limit(1);
  return rows[0]?.document;
}
