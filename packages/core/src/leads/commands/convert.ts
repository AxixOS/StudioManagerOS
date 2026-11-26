/**
 * An enquiry becomes a client (ADR 0046). A client with the same address,
 * written one way, is the one it becomes; otherwise one is made. A company the
 * enquiry named is found by its name, or made. The person sees both first.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { splitName } from '../../clients/domain/csv.ts';
import { phoneKey } from '../../clients/domain/keys.ts';
import { fullName, leadDto, toLeadDtos } from './dto.ts';

const companyName = z
  .string()
  .trim()
  .max(200, 'company_too_long')
  .nullable()
  .transform((value) => (value === null || value === '' ? null : value));

const outcome = z.strictObject({
  client: z.strictObject({ id: z.uuid().nullable(), name: z.string(), isNew: z.boolean() }),
  company: z
    .strictObject({ id: z.uuid().nullable(), name: z.string(), isNew: z.boolean() })
    .nullable(),
});

/** What converting would do, read without writing anything. */
async function plan(tx: StudioTx, lead: queries.leads.Lead, named: string | null) {
  const client = await queries.clients.findClientByEmailKey(tx, lead.emailKey);
  // A client the studio has keeps its company; the enquiry's only counts for one without.
  const own =
    client?.companyId === null || client === undefined
      ? undefined
      : await queries.clients.findCompany(tx, client.companyId);
  const company = own === undefined ? named : own.name;
  const existing =
    own ?? (company === null ? undefined : await queries.clients.findCompanyByName(tx, company));
  return {
    clientRow: client,
    companyRow: existing,
    view: {
      client:
        client === undefined
          ? { id: null, name: lead.name, isNew: true }
          : { id: client.id, name: fullName(client), isNew: false },
      company:
        company === null
          ? null
          : existing === undefined
            ? { id: null, name: company, isNew: true }
            : { id: existing.id, name: existing.name, isNew: false },
    },
  };
}

async function openLead(tx: StudioTx, leadId: string, lock: boolean): Promise<queries.leads.Lead> {
  const lead = lock
    ? await queries.leads.lockLead(tx, leadId)
    : await queries.leads.findLead(tx, leadId);
  if (lead === undefined) throw new CommandError('not_found', 'lead');
  if (lead.status === 'converted') throw new CommandError('conflict', 'lead_converted');
  return lead;
}

export const leadConvertCheck = defineCommand({
  name: 'lead.convert-check',
  summary: 'Show which client and which company an enquiry would become, before converting it.',
  input: z.strictObject({ leadId: z.uuid(), companyName }),
  output: outcome,
  permission: 'leads:read',
  effect: 'read',
  async handler(ctx, { leadId, companyName: company }) {
    const lead = await openLead(ctx.tx, leadId, false);
    return (await plan(ctx.tx, lead, company)).view;
  },
});

export const leadConvert = defineCommand({
  name: 'lead.convert',
  summary: 'Make an enquiry a client, linked to the company it named.',
  input: z.strictObject({ leadId: z.uuid(), companyName }),
  output: outcome.extend({ lead: leadDto }),
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, { leadId, companyName: company }) {
    const lead = await openLead(ctx.tx, leadId, true);
    const planned = await plan(ctx.tx, lead, company);
    const now = ctx.now;

    let companyId: string | null = planned.companyRow?.id ?? null;
    if (company !== null && planned.companyRow === undefined) {
      const made = await queries.clients.insertCompany(ctx.tx, {
        studioId: ctx.studioId,
        name: company,
        vatId: null,
        email: null,
        phone: null,
        street: null,
        postcode: null,
        city: null,
        country: null,
        notes: null,
        now,
      });
      companyId = made.id;
    }

    let client = planned.clientRow;
    if (client === undefined) {
      client = await queries.clients.insertClient(ctx.tx, {
        studioId: ctx.studioId,
        ...splitName(lead.name),
        email: lead.email,
        emailKey: lead.emailKey,
        phone: lead.phone,
        phoneKey: phoneKey(lead.phone),
        street: null,
        postcode: null,
        city: null,
        country: null,
        companyId,
        leadSourceId: lead.leadSourceId,
        notes: null,
        createdByType: ctx.actor.kind,
        createdById: actorId(ctx.actor),
        now,
      });
    } else if (companyId !== null && client.companyId === null) {
      // A client the studio has keeps its company; one without gets the enquiry's.
      client =
        (await queries.clients.updateClient(ctx.tx, client.id, { companyId }, now)) ?? client;
    }

    const converted = await queries.leads.updateLead(
      ctx.tx,
      lead.id,
      { status: 'converted', clientId: client.id, convertedAt: now },
      now,
    );
    if (converted === undefined) throw new CommandError('not_found', 'lead');
    ctx.entity('lead', lead.id);
    const [dto] = await toLeadDtos(ctx.tx, [converted]);
    if (dto === undefined) throw new CommandError('not_found', 'lead');
    return {
      lead: dto,
      client: { id: client.id, name: fullName(client), isNew: planned.clientRow === undefined },
      company:
        planned.view.company === null || companyId === null
          ? null
          : { ...planned.view.company, id: companyId },
    };
  },
});
