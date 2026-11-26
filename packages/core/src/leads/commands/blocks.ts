/**
 * What a studio never wants to hear from again (ADR 0045): an address, a
 * domain and every address under it, or a word in a name or a message. A form
 * that meets one is dropped without a word.
 */
import { LEAD_BLOCK_KINDS, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';

const blockDto = z.strictObject({
  id: z.uuid(),
  kind: z.enum(LEAD_BLOCK_KINDS),
  value: z.string(),
});

/** Each kind as it is compared: lower case, and a domain without an `@` or a leading dot. */
const blockInput = z
  .strictObject({
    kind: z.enum(LEAD_BLOCK_KINDS),
    value: z.string().trim().toLowerCase().min(1, 'value_missing').max(200, 'value_too_long'),
  })
  .transform(({ kind, value }) => ({
    kind,
    value: kind === 'domain' ? value.replace(/^[@.]+/, '') : value,
  }))
  .refine(({ kind, value }) => kind !== 'email' || /^[^\s@]+@[^\s@]+$/.test(value), {
    message: 'email_invalid',
    path: ['value'],
  })
  .refine(({ kind, value }) => kind !== 'domain' || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(value), {
    message: 'domain_invalid',
    path: ['value'],
  })
  .refine(({ kind, value }) => kind !== 'word' || value.length >= 3, {
    message: 'word_too_short',
    path: ['value'],
  });

export const leadBlockList = defineCommand({
  name: 'lead-block.list',
  summary: 'List the addresses, domains and words the studio blocked from its forms.',
  input: z.strictObject({}),
  output: z.strictObject({ blocks: z.array(blockDto) }),
  permission: 'leads:read',
  effect: 'read',
  async handler(ctx) {
    const blocks = await queries.leads.listLeadBlocks(ctx.tx);
    return { blocks: blocks.map(({ id, kind, value }) => ({ id, kind, value })) };
  },
});

export const leadBlockAdd = defineCommand({
  name: 'lead-block.add',
  summary: 'Block an address, a domain or a word from the studio’s forms.',
  input: blockInput,
  output: blockDto,
  permission: 'leads:edit',
  effect: 'write',
  async handler(ctx, { kind, value }) {
    const added = await queries.leads.insertLeadBlock(ctx.tx, {
      studioId: ctx.studioId,
      kind,
      value,
      now: ctx.now,
    });
    if (added === undefined) throw new CommandError('conflict', 'already_blocked');
    ctx.entity('lead-block', added.id);
    return { id: added.id, kind: added.kind, value: added.value };
  },
});

export const leadBlockRemove = defineCommand({
  name: 'lead-block.remove',
  summary: 'Take an address, a domain or a word off the studio’s block list.',
  input: z.strictObject({ blockId: z.uuid() }),
  output: blockDto,
  permission: 'leads:edit',
  effect: 'write',
  async handler(ctx, { blockId }) {
    const removed = await queries.leads.deleteLeadBlock(ctx.tx, blockId);
    if (removed === undefined) throw new CommandError('not_found', 'lead_block');
    ctx.entity('lead-block', removed.id);
    return { id: removed.id, kind: removed.kind, value: removed.value };
  },
});
