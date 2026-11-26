import { desc, eq } from 'drizzle-orm';
import type { AnyTx } from '../client.ts';
import { sandboxMessages } from '../schema/index.ts';

export type SandboxMessage = typeof sandboxMessages.$inferSelect;
export type NewSandboxMessage = Omit<typeof sandboxMessages.$inferInsert, 'id' | 'createdAt'>;

export async function insertSandboxMessage(
  tx: AnyTx,
  message: NewSandboxMessage,
): Promise<{ id: string }> {
  const rows = await tx
    .insert(sandboxMessages)
    .values(message)
    .returning({ id: sandboxMessages.id });
  return rows[0] as { id: string };
}

/** Newest first. Row-level security limits the list to this transaction's scope. */
export function listSandboxMessages(tx: AnyTx, limit = 50): Promise<SandboxMessage[]> {
  return tx.select().from(sandboxMessages).orderBy(desc(sandboxMessages.createdAt)).limit(limit);
}

export async function findSandboxMessage(
  tx: AnyTx,
  id: string,
): Promise<SandboxMessage | undefined> {
  const rows = await tx.select().from(sandboxMessages).where(eq(sandboxMessages.id, id));
  return rows[0];
}
