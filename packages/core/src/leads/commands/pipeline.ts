/**
 * The studio's enquiries: new → contacted → converted, archived to put one
 * away, and the ones two signals of spam met in a list of their own.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, actorId, defineCommand } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { leadDto, toLeadDtos } from './dto.ts';

const LEAD_VIEWS = ['new', 'contacted', 'converted', 'archived', 'suspect'] as const;
const LIST_SIZE = 200;

const optionalText = (max: number, code: string) =>
  z
    .string()
    .trim()
    .max(max, code)
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value));

const contact = {
  name: z.string().trim().min(1, 'name_missing').max(200, 'name_too_long'),
  email: z.string().trim().max(254, 'email_invalid').pipe(z.email('email_invalid')),
  phone: optionalText(40, 'phone_too_long'),
  companyName: optionalText(200, 'company_too_long'),
  leadSourceId: z.uuid().nullable(),
};

async function knownSource(
  tx: Parameters<typeof queries.offer.listLeadSources>[0],
  sourceId: string | null,
): Promise<void> {
  if (sourceId === null) return;
  const sources = await queries.offer.listLeadSources(tx);
  if (!sources.some((source) => source.id === sourceId)) {
    throw new CommandError('not_found', 'lead_source');
  }
}

async function oneLead(
  tx: Parameters<typeof queries.leads.findLead>[0],
  lead: queries.leads.Lead | undefined,
) {
  if (lead === undefined) throw new CommandError('not_found', 'lead');
  const [dto] = await toLeadDtos(tx, [lead]);
  if (dto === undefined) throw new CommandError('not_found', 'lead');
  return dto;
}

export const leadList = defineCommand({
  name: 'lead.list',
  summary: 'List the studio’s enquiries of one kind, newest first, with how many each list holds.',
  input: z.strictObject({ view: z.enum(LEAD_VIEWS) }),
  output: z.strictObject({
    leads: z.array(leadDto),
    counts: z.record(z.enum(LEAD_VIEWS), z.int()),
  }),
  permission: 'leads:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, { view }) {
    const leads = await queries.leads.listLeads(ctx.tx, view, LIST_SIZE);
    return {
      leads: await toLeadDtos(ctx.tx, leads),
      counts: await queries.leads.countLeads(ctx.tx),
    };
  },
});

export const leadGet = defineCommand({
  name: 'lead.get',
  summary: 'Show one enquiry, with where it came from and the client it became.',
  input: z.strictObject({ leadId: z.uuid() }),
  output: leadDto,
  permission: 'leads:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, { leadId }) {
    return oneLead(ctx.tx, await queries.leads.findLead(ctx.tx, leadId));
  },
});

export const leadAdd = defineCommand({
  name: 'lead.add',
  summary: 'Type in an enquiry that came by telephone, by email or in person.',
  input: z.strictObject({
    ...contact,
    message: optionalText(5_000, 'message_too_long'),
  }),
  output: leadDto,
  permission: 'leads:edit',
  effect: 'write',
  // The assistant may prepare an enquiry somebody told it of; a person adds it (ADR 0056).
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  preview(_ctx, input) {
    return Promise.resolve({
      facts: [
        { key: 'name', value: input.name },
        { key: 'email', value: input.email },
        { key: 'phone', value: input.phone ?? '' },
        { key: 'company', value: input.companyName ?? '' },
      ],
    });
  },
  async handler(ctx, input) {
    await knownSource(ctx.tx, input.leadSourceId);
    const lead = await queries.leads.insertLead(ctx.tx, {
      studioId: ctx.studioId,
      form: 'manual',
      suspect: false,
      name: input.name,
      email: input.email,
      emailKey: emailKey(input.email) ?? input.email.toLowerCase(),
      phone: input.phone,
      companyName: input.companyName,
      message: input.message,
      preferredDate: null,
      pagePath: null,
      campaign: null,
      leadSourceId: input.leadSourceId,
      createdByType: ctx.actor.kind,
      createdById: actorId(ctx.actor),
      now: ctx.now,
    });
    ctx.entity('lead', lead.id);
    return oneLead(ctx.tx, lead);
  },
});

export const leadUpdate = defineCommand({
  name: 'lead.update',
  summary:
    'Correct who wrote an enquiry, how to reach them, their company or where they came from.',
  input: z.strictObject({ leadId: z.uuid(), ...contact }),
  output: leadDto,
  permission: 'leads:edit',
  effect: 'write',
  async handler(ctx, { leadId, ...change }) {
    await knownSource(ctx.tx, change.leadSourceId);
    const lead = await queries.leads.updateLead(
      ctx.tx,
      leadId,
      { ...change, emailKey: emailKey(change.email) ?? change.email.toLowerCase() },
      ctx.now,
    );
    if (lead !== undefined) ctx.entity('lead', lead.id);
    return oneLead(ctx.tx, lead);
  },
});

export const leadSetStatus = defineCommand({
  name: 'lead.set-status',
  summary:
    'Move an enquiry along: new, contacted, or archived to put it away. Converting is its own step.',
  input: z.strictObject({ leadId: z.uuid(), status: z.enum(['new', 'contacted', 'archived']) }),
  output: leadDto,
  permission: 'leads:edit',
  effect: 'write',
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  async preview(ctx, { leadId, status }) {
    const lead = await queries.leads.lockLead(ctx.tx, leadId);
    if (lead === undefined) throw new CommandError('not_found', 'lead');
    return {
      facts: [
        { key: 'lead', value: lead.name },
        { key: 'status', value: status },
      ],
    };
  },
  async handler(ctx, { leadId, status }) {
    const lead = await queries.leads.lockLead(ctx.tx, leadId);
    if (lead === undefined) throw new CommandError('not_found', 'lead');
    // An enquiry that became a client stays converted: the client is the record now.
    if (lead.status === 'converted') throw new CommandError('conflict', 'lead_converted');
    ctx.entity('lead', lead.id);
    return oneLead(ctx.tx, await queries.leads.updateLead(ctx.tx, leadId, { status }, ctx.now));
  },
});

export const leadSetSuspect = defineCommand({
  name: 'lead.set-suspect',
  summary: 'Say that an enquiry is not spam after all, or that it is.',
  input: z.strictObject({ leadId: z.uuid(), suspect: z.boolean() }),
  output: leadDto,
  permission: 'leads:edit',
  effect: 'write',
  async handler(ctx, { leadId, suspect }) {
    const lead = await queries.leads.updateLead(ctx.tx, leadId, { suspect }, ctx.now);
    if (lead !== undefined) ctx.entity('lead', lead.id);
    return oneLead(ctx.tx, lead);
  },
});
