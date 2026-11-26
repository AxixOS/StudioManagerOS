/**
 * Signing a contract (ADR 0058): the client in the portal, signing or
 * declining, and the studio countersigning in the app. Each signature keeps
 * the hash of what it signed, the consent's words as shown, and the evidence
 * the request carried: read by the route from the request, never from a form.
 */
import { isUniqueViolation, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { portalActorOf } from '../../portal/commands/sign-in.ts';
import {
  MAX_DRAWN_CHARS,
  MAX_TYPED_CHARS,
  signatureProblem,
  typedName,
  type Signature,
} from '../domain/signature.ts';
import { CONSENT, MAX_DECLINE_REASON } from '../domain/terms.ts';
import { localeOf, lockedContract, nameOf } from './load.ts';

const signatureInput = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('typed'), name: z.string().max(MAX_TYPED_CHARS * 2) }),
  z.strictObject({ method: z.literal('drawn'), path: z.string().max(MAX_DRAWN_CHARS * 2) }),
]);

/** What the request said about itself, as the route read it. */
export const evidenceSchema = z.strictObject({
  ipAddress: z.string().max(64).nullable(),
  userAgent: z.string().max(512).nullable(),
});

/** What a signature is kept as: refused when it is not one, never shortened. */
function markOf(signature: Signature): { method: 'drawn' | 'typed'; mark: string } {
  const problem = signatureProblem(signature);
  if (problem !== null) {
    throw new CommandError('invalid_input', problem, [{ path: 'signature', code: problem }]);
  }
  return signature.method === 'drawn'
    ? { method: 'drawn', mark: signature.path }
    : { method: 'typed', mark: typedName(signature.name) };
}

/** The contract of this client, by its reference: anything else is not found. */
async function clientsContract(
  tx: Parameters<typeof queries.contracts.findContractByRef>[0],
  ref: string,
  clientId: string | null,
) {
  const found = await queries.contracts.findContractByRef(tx, ref);
  if (found === undefined || clientId === null || found.clientId !== clientId) {
    throw new CommandError('not_found', 'contract');
  }
  return lockedContract(tx, found.id);
}

/** A sent contract still waiting for the client, and the time not yet up. */
function stillOpen(contract: { status: string; openUntil: Date | null }, now: Date): void {
  if (contract.status !== 'sent') throw new CommandError('conflict', 'contract_not_open');
  if (contract.openUntil === null || contract.openUntil <= now) {
    throw new CommandError('conflict', 'contract_closed');
  }
}

const refSchema = z.string().regex(/^[a-f0-9]{32}$/);

export const contractSign = defineCommand({
  name: 'contract.sign',
  summary: 'Sign a contract one was sent, in the portal, by drawing or typing one’s name.',
  input: z.strictObject({
    ref: refSchema,
    /** The hash the page showed: the contract must still say exactly that. */
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    signature: signatureInput,
    consent: z.literal(true),
    evidence: evidenceSchema,
  }),
  output: z.strictObject({ signed: z.literal(true) }),
  permission: 'contracts:read',
  effect: 'write',
  exposure: { portal: true },
  // The audit keeps that it was signed and how, not the mark or where it came from.
  redact: (input) => ({ ref: input.ref, method: input.signature.method }),
  async handler(ctx, input) {
    const me = portalActorOf(ctx.actor);
    const contract = await clientsContract(ctx.tx, input.ref, me.clientId);
    stillOpen(contract, ctx.now);
    if (contract.contentHash !== input.contentHash) {
      throw new CommandError('conflict', 'contract_changed');
    }
    const client = await queries.clients.findClient(ctx.tx, contract.clientId);
    if (client === undefined) throw new CommandError('not_found', 'client');
    const { method, mark } = markOf(input.signature);
    try {
      await queries.contracts.insertSignature(ctx.tx, {
        studioId: ctx.studioId,
        contractId: contract.id,
        party: 'client',
        signerName: nameOf(client),
        viewerId: me.viewerId,
        method,
        mark,
        consent: CONSENT[localeOf(contract.locale)],
        contentHash: input.contentHash,
        ipAddress: input.evidence.ipAddress,
        userAgent: input.evidence.userAgent,
        signedAt: ctx.now,
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'already_signed');
      throw error;
    }
    await queries.contracts.updateContract(ctx.tx, contract.id, { status: 'signed' }, ctx.now);
    ctx.entity('contract', contract.id);
    return { signed: true as const };
  },
});

export const contractDecline = defineCommand({
  name: 'contract.decline',
  summary: 'Decline a contract one was sent, in the portal, with a reason or without one.',
  input: z.strictObject({
    ref: refSchema,
    reason: z.string().trim().max(MAX_DECLINE_REASON).default(''),
  }),
  output: z.strictObject({ declined: z.literal(true) }),
  permission: 'contracts:read',
  effect: 'write',
  exposure: { portal: true },
  redact: (input) => ({ ref: input.ref }),
  async handler(ctx, { ref, reason }) {
    const me = portalActorOf(ctx.actor);
    const contract = await clientsContract(ctx.tx, ref, me.clientId);
    stillOpen(contract, ctx.now);
    await queries.contracts.updateContract(
      ctx.tx,
      contract.id,
      { status: 'declined', declinedAt: ctx.now, declineReason: reason === '' ? null : reason },
      ctx.now,
    );
    ctx.entity('contract', contract.id);
    return { declined: true as const };
  },
});

export const contractCountersign = defineCommand({
  name: 'contract.countersign',
  summary:
    'Sign a contract for the studio after the client signed it: it is executed, and the client gets the executed copy.',
  input: z.strictObject({
    id: z.uuid(),
    /** The name of the person who signs for the studio, as it is printed. */
    name: z.string().trim().min(2).max(MAX_TYPED_CHARS),
    signature: signatureInput,
    consent: z.literal(true),
    evidence: evidenceSchema,
  }),
  output: z.strictObject({ executed: z.literal(true) }),
  permission: 'contracts:countersign',
  effect: 'write',
  redact: (input) => ({ id: input.id, method: input.signature.method }),
  async handler(ctx, input) {
    // A person signs for the studio themselves: no assistant, no client, no job.
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'person_signs');
    const contract = await lockedContract(ctx.tx, input.id);
    if (contract.status !== 'signed' || contract.contentHash === null) {
      throw new CommandError('conflict', 'client_not_signed');
    }
    const signatures = await queries.contracts.signaturesOf(ctx.tx, contract.id);
    const client = signatures.find((signature) => signature.party === 'client');
    // Both sign the same words: a client's signature of another text would be caught here.
    if (client === undefined || client.contentHash !== contract.contentHash) {
      throw new CommandError('conflict', 'client_not_signed');
    }
    const { method, mark } = markOf(input.signature);
    try {
      await queries.contracts.insertSignature(ctx.tx, {
        studioId: ctx.studioId,
        contractId: contract.id,
        party: 'studio',
        signerName: input.name,
        userId: ctx.actor.userId,
        method,
        mark,
        consent: CONSENT[localeOf(contract.locale)],
        contentHash: contract.contentHash,
        ipAddress: input.evidence.ipAddress,
        userAgent: input.evidence.userAgent,
        signedAt: ctx.now,
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'already_signed');
      throw error;
    }
    await queries.contracts.updateContract(
      ctx.tx,
      contract.id,
      { status: 'executed', executedAt: ctx.now },
      ctx.now,
    );
    await ctx.emit('contract/executed', { studioId: ctx.studioId, contractId: contract.id });
    ctx.entity('contract', contract.id);
    return { executed: true as const };
  },
});
