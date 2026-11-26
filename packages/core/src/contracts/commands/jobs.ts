/**
 * The jobs app's side of a contract (ADR 0058): everything the executed PDF
 * and its email need, keeping the PDF once with its SHA-256, and closing the
 * contracts nobody signed in time.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { asSignature, signatureSchema } from './view.ts';
import { localeOf, nameOf } from './load.ts';

/** Where an executed contract's PDF is kept: made from ids, never from a name. */
export const contractFileKey = (studioId: string, contractId: string): string =>
  `contracts/${studioId}/${contractId}.pdf`;

export const contractLetter = defineCommand({
  name: 'contract.letter',
  summary:
    'Load an executed contract with its signatures, for its PDF and the email that carries it.',
  input: z.strictObject({ contractId: z.uuid() }),
  output: z.strictObject({
    title: z.string(),
    locale: z.enum(['de', 'en']),
    timeZone: z.string(),
    studioName: z.string(),
    client: z.strictObject({ name: z.string(), email: z.string().nullable() }),
    blocks: z.array(z.strictObject({ kind: z.enum(['heading', 'paragraph']), text: z.string() })),
    contentHash: z.string(),
    sentAt: z.iso.datetime(),
    executedAt: z.iso.datetime(),
    signatures: z.array(signatureSchema),
    storageKey: z.string(),
    /** The approved send the executed copy goes out under. */
    sendApprovalId: z.uuid().nullable(),
    file: z.strictObject({ sha256: z.string(), sizeBytes: z.int() }).nullable(),
  }),
  permission: 'contracts:deliver',
  effect: 'read',
  async handler(ctx, { contractId }) {
    const contract = await queries.contracts.findContract(ctx.tx, contractId);
    if (
      contract === undefined ||
      contract.status !== 'executed' ||
      contract.contentHash === null ||
      contract.sentAt === null ||
      contract.executedAt === null
    ) {
      throw new CommandError('not_found', 'contract');
    }
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const client = await queries.clients.findClient(ctx.tx, contract.clientId);
    if (studio === undefined || client === undefined) throw new CommandError('not_found', 'client');
    const signatures = await queries.contracts.signaturesOf(ctx.tx, contract.id);
    const file = await queries.contracts.fileOfContract(ctx.tx, contract.id);
    ctx.entity('contract', contract.id);
    return {
      title: contract.title,
      locale: localeOf(contract.locale),
      timeZone: studio.timeZone,
      studioName: studio.name,
      client: {
        name: nameOf(client),
        email: emailKey(client.email) === null ? null : client.email,
      },
      blocks: contract.blocks ?? [],
      contentHash: contract.contentHash,
      sentAt: contract.sentAt.toISOString(),
      executedAt: contract.executedAt.toISOString(),
      signatures: signatures.map(asSignature),
      storageKey: contractFileKey(ctx.studioId, contract.id),
      sendApprovalId: contract.sendApprovalId,
      file: file === undefined ? null : { sha256: file.sha256, sizeBytes: file.sizeBytes },
    };
  },
});

export const contractRecordFile = defineCommand({
  name: 'contract.record-file',
  summary: "Keep an executed contract's PDF, with its SHA-256, once.",
  input: z.strictObject({
    contractId: z.uuid(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    sizeBytes: z.int().positive(),
  }),
  output: z.strictObject({ kept: z.boolean() }),
  permission: 'contracts:deliver',
  effect: 'write',
  async handler(ctx, { contractId, sha256, sizeBytes }) {
    const contract = await queries.contracts.findContract(ctx.tx, contractId);
    if (contract === undefined || contract.status !== 'executed') {
      throw new CommandError('not_found', 'contract');
    }
    const kept = await queries.contracts.insertContractFile(ctx.tx, {
      studioId: ctx.studioId,
      contractId,
      storageKey: contractFileKey(ctx.studioId, contractId),
      sha256,
      sizeBytes,
    });
    ctx.entity('contract', contractId);
    return { kept };
  },
});

export const contractCloseDue = defineCommand({
  name: 'contract.close-due',
  summary: 'Close the sent contracts nobody signed in time.',
  input: z.strictObject({}),
  output: z.strictObject({ closed: z.int() }),
  permission: 'contracts:deliver',
  effect: 'write',
  async handler(ctx) {
    const due = await queries.contracts.contractsPastTheirTime(ctx.tx, ctx.now);
    let closed = 0;
    for (const found of due) {
      // Locked first: a client who signed a moment ago keeps their signature.
      const contract = await queries.contracts.lockContract(ctx.tx, found.id);
      if (contract?.status !== 'sent') continue;
      closed += 1;
      await queries.contracts.updateContract(
        ctx.tx,
        contract.id,
        { status: 'expired', closedAt: ctx.now },
        ctx.now,
      );
      ctx.entity('contract', contract.id);
    }
    return { closed };
  },
});
