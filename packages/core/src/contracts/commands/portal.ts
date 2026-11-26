/**
 * A client's contracts in the portal (ADR 0058): what one says, whether it
 * waits for them, and the words of the box they tick. It names nothing of the
 * studio's but its name, and shows a signature only as who signed and when.
 */
import { CONTRACT_STATUSES, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { portalActorOf } from '../../portal/commands/sign-in.ts';
import { CONSENT } from '../domain/terms.ts';
import { localeOf } from './load.ts';

export const contractPortalView = defineCommand({
  name: 'contract.portal-view',
  summary:
    'Read a contract one was sent, in the portal: what it says and whether it waits for a signature.',
  input: z.strictObject({ ref: z.string().regex(/^[a-f0-9]{32}$/) }),
  output: z.strictObject({
    title: z.string(),
    locale: z.enum(['de', 'en']),
    status: z.enum(CONTRACT_STATUSES),
    /** It waits for this client's signature, and its time is not up. */
    signable: z.boolean(),
    blocks: z.array(z.strictObject({ kind: z.enum(['heading', 'paragraph']), text: z.string() })),
    contentHash: z.string(),
    openUntil: z.iso.datetime().nullable(),
    consent: z.string(),
    signed: z.array(
      z.strictObject({
        party: z.enum(['client', 'studio']),
        signerName: z.string(),
        signedAt: z.iso.datetime(),
      }),
    ),
    declinedAt: z.iso.datetime().nullable(),
  }),
  permission: 'contracts:read',
  effect: 'read',
  exposure: { portal: true },
  async handler(ctx, { ref }) {
    const me = portalActorOf(ctx.actor);
    const contract = await queries.contracts.findContractByRef(ctx.tx, ref);
    if (
      contract === undefined ||
      me.clientId === null ||
      contract.clientId !== me.clientId ||
      contract.contentHash === null
    ) {
      throw new CommandError('not_found', 'contract');
    }
    const signatures = await queries.contracts.signaturesOf(ctx.tx, contract.id);
    ctx.entity('contract', contract.id);
    return {
      title: contract.title,
      locale: localeOf(contract.locale),
      status: contract.status,
      signable:
        contract.status === 'sent' && contract.openUntil !== null && contract.openUntil > ctx.now,
      blocks: contract.blocks ?? [],
      contentHash: contract.contentHash,
      openUntil: contract.openUntil?.toISOString() ?? null,
      consent: CONSENT[localeOf(contract.locale)],
      signed: signatures.map((signature) => ({
        party: signature.party,
        signerName: signature.signerName,
        signedAt: signature.signedAt.toISOString(),
      })),
      declinedAt: contract.declinedAt?.toISOString() ?? null,
    };
  },
});
