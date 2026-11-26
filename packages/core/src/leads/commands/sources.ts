/**
 * Where the studio's enquiries come from (ADR 0045): Google, Instagram, a fair.
 * A campaign tag that names one sets an enquiry's source. Renaming or removing
 * a source leaves the enquiries and clients that carry it as they are, and a
 * removed source can be put back.
 */
import { isUniqueViolation, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';

const sourceName = z.string().trim().min(1, 'name_missing').max(60, 'name_too_long');
const sourceDto = z.strictObject({ id: z.uuid(), name: z.string() });

export const leadSourceAdd = defineCommand({
  name: 'lead-source.add',
  summary: 'Add a place the studio’s enquiries come from, such as a fair or a newsletter.',
  input: z.strictObject({ name: sourceName }),
  output: sourceDto,
  permission: 'leads:edit',
  effect: 'write',
  async handler(ctx, { name }) {
    const source = await queries.offer.insertLeadSource(ctx.tx, {
      studioId: ctx.studioId,
      name,
      now: ctx.now,
    });
    // A name is there once per studio, whatever its capitals.
    if (source === undefined) throw new CommandError('conflict', 'source_exists');
    ctx.entity('lead-source', source.id);
    return { id: source.id, name: source.name };
  },
});

export const leadSourceRename = defineCommand({
  name: 'lead-source.rename',
  summary: 'Give a lead source another name. Enquiries and clients keep it.',
  input: z.strictObject({ sourceId: z.uuid(), name: sourceName }),
  output: sourceDto,
  permission: 'leads:edit',
  effect: 'write',
  async handler(ctx, { sourceId, name }) {
    let source: queries.offer.LeadSource | undefined;
    try {
      source = await queries.offer.renameLeadSource(ctx.tx, sourceId, name);
    } catch (error) {
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'source_exists');
      throw error;
    }
    if (source === undefined) throw new CommandError('not_found', 'lead_source');
    ctx.entity('lead-source', source.id);
    return { id: source.id, name: source.name };
  },
});

export const leadSourceRemove = defineCommand({
  name: 'lead-source.remove',
  summary: 'Take a lead source off the list. Enquiries and clients that name it keep it.',
  input: z.strictObject({ sourceId: z.uuid() }),
  output: sourceDto,
  permission: 'leads:edit',
  effect: 'write',
  async handler(ctx, { sourceId }) {
    const source = await queries.offer.setLeadSourceRemoved(ctx.tx, sourceId, true, ctx.now);
    if (source === undefined) throw new CommandError('not_found', 'lead_source');
    ctx.entity('lead-source', source.id);
    return { id: source.id, name: source.name };
  },
});

export const leadSourceRestore = defineCommand({
  name: 'lead-source.restore',
  summary: 'Put a removed lead source back on the list.',
  input: z.strictObject({ sourceId: z.uuid() }),
  output: sourceDto,
  permission: 'leads:edit',
  effect: 'write',
  async handler(ctx, { sourceId }) {
    let source: queries.offer.LeadSource | undefined;
    try {
      source = await queries.offer.setLeadSourceRemoved(ctx.tx, sourceId, false, ctx.now);
    } catch (error) {
      // Another source took its name in the meantime.
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'source_exists');
      throw error;
    }
    if (source === undefined) throw new CommandError('not_found', 'lead_source');
    ctx.entity('lead-source', source.id);
    return { id: source.id, name: source.name };
  },
});
