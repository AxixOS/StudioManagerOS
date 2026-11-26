/**
 * Sending a contract (ADR 0058): a proposal a person approves. Approving it
 * takes the snapshot (what it says, filled in, and its SHA-256), opens it for
 * signing for 30 days, and emails the client a link into the portal.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { lastOpenDay } from '../../galleries/domain/galleries.ts';
import { contractPath, sentLinkExpiry } from '../../portal/domain/portal.ts';
import { mergeBlocks, mergeProblems, readTemplate } from '../domain/merge.ts';
import { contentHash } from '../domain/signature.ts';
import { contractValues, signUntil } from '../domain/terms.ts';
import { fieldSources, localeOf, lockedContract } from './load.ts';

export const contractSend = defineCommand({
  name: 'contract.send',
  summary:
    'Send a contract to its client to sign in the portal: what it says is fixed from then on.',
  input: z.strictObject({ id: z.uuid() }),
  output: z.strictObject({ contentHash: z.string(), openUntil: z.iso.datetime() }),
  permission: 'contracts:send',
  effect: 'send',
  proposalTtlSeconds: 7 * 24 * 3600,
  async preview(ctx, { id }) {
    const contract = await queries.contracts.findContract(ctx.tx, id);
    if (contract === undefined) throw new CommandError('not_found', 'contract');
    const client = await queries.clients.findClient(ctx.tx, contract.clientId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    return {
      facts: [
        { key: 'contract', value: contract.title },
        { key: 'to', value: client?.email ?? '' },
        { key: 'lastDay', value: lastOpenDay(signUntil(ctx.now), studio?.timeZone ?? 'UTC') },
      ],
    };
  },
  async handler(ctx, { id }) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    const contract = await lockedContract(ctx.tx, id);
    if (contract.status !== 'draft') throw new CommandError('conflict', 'contract_sent');
    const client = await queries.clients.findClient(ctx.tx, contract.clientId);
    const key = emailKey(client?.email);
    if (client === undefined || key === null) {
      throw new CommandError('conflict', 'client_has_no_email');
    }

    const sources = await fieldSources(ctx.tx, ctx.studioId, contract, ctx.now);
    const values = contractValues(sources, contract.values);
    const template = readTemplate(contract.body);
    const problems = mergeProblems(template, values);
    if (problems.length > 0) {
      throw new CommandError(
        'conflict',
        'fields_missing',
        problems.map((problem) => ({
          path:
            problem.code === 'missing-field'
              ? problem.key
              : problem.code === 'unknown-field'
                ? problem.token
                : 'body',
          code: problem.code,
        })),
      );
    }
    const blocks = mergeBlocks(template, values);
    const hash = contentHash({ title: contract.title, locale: contract.locale, blocks });
    const openUntil = signUntil(ctx.now);
    await queries.contracts.updateContract(
      ctx.tx,
      contract.id,
      {
        status: 'sent',
        blocks,
        contentHash: hash,
        sentAt: ctx.now,
        sendApprovalId: ctx.approvalId,
        openUntil,
      },
      ctx.now,
    );

    const viewer = await queries.portal.ensureViewer(ctx.tx, {
      studioId: ctx.studioId,
      email: client.email ?? '',
      emailKey: key,
      clientId: client.id,
    });
    const link = await queries.portal.insertLink(ctx.tx, {
      studioId: ctx.studioId,
      viewerId: viewer.id,
      kind: 'contract',
      landing: contractPath(contract.ref),
      locale: localeOf(contract.locale),
      expiresAt: sentLinkExpiry(ctx.now),
      createdAt: ctx.now,
    });
    await ctx.emit('portal/link.created', { studioId: ctx.studioId, linkId: link.id });
    ctx.entity('contract', contract.id);
    return { contentHash: hash, openUntil: openUntil.toISOString() };
  },
});
