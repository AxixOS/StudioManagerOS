/**
 * Contracts (ADR 0058): the studio's templates, its contracts, their
 * signatures and the executed PDF.
 */
import { and, asc, desc, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  clients,
  contractFiles,
  contractSignatures,
  contracts,
  contractTemplates,
} from '../schema/index.ts';

export type ContractTemplate = typeof contractTemplates.$inferSelect;
export type Contract = typeof contracts.$inferSelect;
export type ContractSignature = typeof contractSignatures.$inferSelect;
export type ContractFile = typeof contractFiles.$inferSelect;

// ── Templates ───────────────────────────────────────────────────────────────

export async function insertTemplate(
  tx: StudioTx,
  template: typeof contractTemplates.$inferInsert,
): Promise<ContractTemplate> {
  const rows = await tx.insert(contractTemplates).values(template).returning();
  return rows[0] as ContractTemplate;
}

export async function findTemplate(
  tx: StudioTx,
  id: string,
): Promise<ContractTemplate | undefined> {
  const rows = await tx
    .select()
    .from(contractTemplates)
    .where(eq(contractTemplates.id, id))
    .limit(1);
  return rows[0];
}

/** The studio's templates, by name; archived ones only when asked for. */
export async function listTemplates(
  tx: StudioTx,
  { archived }: { archived: boolean },
): Promise<ContractTemplate[]> {
  return tx
    .select()
    .from(contractTemplates)
    .where(archived ? undefined : isNull(contractTemplates.archivedAt))
    .orderBy(asc(contractTemplates.name), asc(contractTemplates.id));
}

/** The starters the studio already has a copy of, by key and language. */
export async function startersCopied(tx: StudioTx): Promise<{ starter: string; locale: string }[]> {
  const rows = await tx
    .select({ starter: contractTemplates.starter, locale: contractTemplates.locale })
    .from(contractTemplates);
  return rows.flatMap((row) =>
    row.starter === null ? [] : [{ starter: row.starter, locale: row.locale }],
  );
}

export async function updateTemplate(
  tx: StudioTx,
  id: string,
  change: Partial<Pick<ContractTemplate, 'name' | 'locale' | 'body' | 'archivedAt'>>,
  now: Date,
): Promise<void> {
  await tx
    .update(contractTemplates)
    .set({ ...change, updatedAt: now })
    .where(eq(contractTemplates.id, id));
}

// ── Contracts ───────────────────────────────────────────────────────────────

export async function insertContract(
  tx: StudioTx,
  contract: typeof contracts.$inferInsert,
): Promise<Contract> {
  const rows = await tx.insert(contracts).values(contract).returning();
  return rows[0] as Contract;
}

export async function findContract(tx: StudioTx, id: string): Promise<Contract | undefined> {
  const rows = await tx
    .select()
    .from(contracts)
    .where(and(eq(contracts.id, id), isNull(contracts.deletedAt)))
    .limit(1);
  return rows[0];
}

export async function findContractByRef(tx: StudioTx, ref: string): Promise<Contract | undefined> {
  const rows = await tx
    .select()
    .from(contracts)
    .where(and(eq(contracts.ref, ref), isNull(contracts.deletedAt)))
    .limit(1);
  return rows[0];
}

/** The same contract, locked: for a send, a signature, a decline or the close. */
export async function lockContract(tx: StudioTx, id: string): Promise<Contract | undefined> {
  const rows = await tx
    .select()
    .from(contracts)
    .where(and(eq(contracts.id, id), isNull(contracts.deletedAt)))
    .limit(1)
    .for('update');
  return rows[0];
}

export async function updateContract(
  tx: StudioTx,
  id: string,
  change: Partial<
    Pick<
      Contract,
      | 'title'
      | 'body'
      | 'values'
      | 'appointmentId'
      | 'status'
      | 'blocks'
      | 'contentHash'
      | 'sentAt'
      | 'sendApprovalId'
      | 'openUntil'
      | 'declinedAt'
      | 'declineReason'
      | 'closedAt'
      | 'executedAt'
      | 'deletedAt'
    >
  >,
  now: Date,
): Promise<void> {
  await tx
    .update(contracts)
    .set({ ...change, updatedAt: now })
    .where(eq(contracts.id, id));
}

/** Puts a draft aside (`at`), or brings it back (`null`). Whether there was such a draft. */
export async function setDraftAside(
  tx: StudioTx,
  id: string,
  at: Date | null,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(contracts)
    .set({ deletedAt: at, updatedAt: now })
    .where(and(eq(contracts.id, id), eq(contracts.status, 'draft')))
    .returning({ id: contracts.id });
  return rows.length > 0;
}

export type ContractRow = Pick<
  Contract,
  'id' | 'title' | 'status' | 'clientId' | 'sentAt' | 'openUntil' | 'executedAt' | 'createdAt'
> & { clientName: string };

/** The studio's contracts, newest first, with their client's name. */
export async function listContracts(
  tx: StudioTx,
  { clientId }: { clientId?: string } = {},
): Promise<ContractRow[]> {
  return tx
    .select({
      id: contracts.id,
      title: contracts.title,
      status: contracts.status,
      clientId: contracts.clientId,
      clientName: sql<string>`btrim(${clients.firstName} || ' ' || ${clients.lastName})`,
      sentAt: contracts.sentAt,
      openUntil: contracts.openUntil,
      executedAt: contracts.executedAt,
      createdAt: contracts.createdAt,
    })
    .from(contracts)
    .innerJoin(
      clients,
      and(eq(clients.studioId, contracts.studioId), eq(clients.id, contracts.clientId)),
    )
    .where(
      and(
        isNull(contracts.deletedAt),
        clientId === undefined ? undefined : eq(contracts.clientId, clientId),
      ),
    )
    .orderBy(desc(contracts.createdAt), desc(contracts.id))
    .limit(500);
}

/** A client's contracts that were sent, for the portal: newest first. */
export async function sentContractsOfClient(tx: StudioTx, clientId: string): Promise<Contract[]> {
  return tx
    .select()
    .from(contracts)
    .where(
      and(
        eq(contracts.clientId, clientId),
        isNull(contracts.deletedAt),
        inArray(contracts.status, ['sent', 'signed', 'executed', 'declined', 'expired']),
      ),
    )
    .orderBy(desc(contracts.sentAt), desc(contracts.id))
    .limit(100);
}

/** Sent contracts nobody signed by `now`: the sweep closes them. */
export async function contractsPastTheirTime(tx: StudioTx, now: Date): Promise<Contract[]> {
  return tx
    .select()
    .from(contracts)
    .where(and(eq(contracts.status, 'sent'), lte(contracts.openUntil, now)))
    .orderBy(asc(contracts.openUntil))
    .limit(200);
}

// ── Signatures and the executed PDF ─────────────────────────────────────────

export async function insertSignature(
  tx: StudioTx,
  signature: typeof contractSignatures.$inferInsert,
): Promise<ContractSignature> {
  const rows = await tx.insert(contractSignatures).values(signature).returning();
  return rows[0] as ContractSignature;
}

/** A contract's signatures: the client's first. */
export async function signaturesOf(tx: StudioTx, contractId: string): Promise<ContractSignature[]> {
  return tx
    .select()
    .from(contractSignatures)
    .where(eq(contractSignatures.contractId, contractId))
    .orderBy(asc(contractSignatures.signedAt), asc(contractSignatures.id));
}

/** Keeps the executed PDF once; a second job that made one too keeps nothing. */
export async function insertContractFile(
  tx: StudioTx,
  file: typeof contractFiles.$inferInsert,
): Promise<boolean> {
  const rows = await tx
    .insert(contractFiles)
    .values(file)
    .onConflictDoNothing({ target: [contractFiles.studioId, contractFiles.contractId] })
    .returning({ id: contractFiles.id });
  return rows.length > 0;
}

export async function fileOfContract(
  tx: StudioTx,
  contractId: string,
): Promise<ContractFile | undefined> {
  const rows = await tx
    .select()
    .from(contractFiles)
    .where(eq(contractFiles.contractId, contractId))
    .limit(1);
  return rows[0];
}
