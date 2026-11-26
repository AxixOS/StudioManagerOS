import type { AnyTx } from '../client.ts';
import { auditLog } from '../schema/index.ts';

export type AuditEntry = Omit<typeof auditLog.$inferInsert, 'id' | 'createdAt'>;

/** Appends one entry. The application role can insert and read this table, never change it. */
export async function insertAuditEntry(tx: AnyTx, entry: AuditEntry): Promise<void> {
  await tx.insert(auditLog).values(entry);
}
