import { and, desc, eq, gt } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { proposals } from '../schema/index.ts';

export type Proposal = typeof proposals.$inferSelect;
export type NewProposal = Omit<
  typeof proposals.$inferInsert,
  'id' | 'status' | 'createdAt' | 'decidedAt' | 'decidedBy' | 'failure'
>;

export async function insertProposal(tx: StudioTx, proposal: NewProposal): Promise<Proposal> {
  const rows = await tx.insert(proposals).values(proposal).returning();
  return rows[0] as Proposal;
}

export async function findProposal(tx: StudioTx, id: string): Promise<Proposal | undefined> {
  const rows = await tx.select().from(proposals).where(eq(proposals.id, id));
  return rows[0];
}

/** Locks the row until the transaction ends, so a proposal can be decided only once. */
export async function lockProposal(tx: StudioTx, id: string): Promise<Proposal | undefined> {
  const rows = await tx.select().from(proposals).where(eq(proposals.id, id)).for('update');
  return rows[0];
}

export async function decideProposal(
  tx: StudioTx,
  id: string,
  decision: {
    status: 'executed' | 'dismissed' | 'failed';
    decidedBy: string;
    decidedAt: Date;
    failure?: string;
  },
): Promise<boolean> {
  const rows = await tx
    .update(proposals)
    .set(decision)
    .where(and(eq(proposals.id, id), eq(proposals.status, 'pending')))
    .returning({ id: proposals.id });
  return rows.length === 1;
}

/** The proposals still waiting for a person, newest first: pending and not yet expired. */
export async function listPendingProposals(tx: StudioTx, now: Date): Promise<Proposal[]> {
  return tx
    .select()
    .from(proposals)
    .where(and(eq(proposals.status, 'pending'), gt(proposals.expiresAt, now)))
    .orderBy(desc(proposals.createdAt))
    .limit(100);
}
