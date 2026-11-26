/**
 * An enquiry as the admin sees it. It never leaves the admin: the public site
 * only ever hears "received" (ADR 0045).
 */
import { LEAD_FORMS, LEAD_STATUSES, queries } from '@studio/db';
import { z } from 'zod';
import { CAMPAIGN_TAGS } from '../domain/campaign.ts';

export const campaignSchema = z.strictObject(
  Object.fromEntries(CAMPAIGN_TAGS.map((tag) => [tag, z.string().max(100).optional()])) as Record<
    (typeof CAMPAIGN_TAGS)[number],
    z.ZodOptional<z.ZodString>
  >,
);

export const leadDto = z.strictObject({
  id: z.uuid(),
  form: z.enum(LEAD_FORMS),
  status: z.enum(LEAD_STATUSES),
  suspect: z.boolean(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  companyName: z.string().nullable(),
  message: z.string().nullable(),
  preferredDate: z.iso.date().nullable(),
  /** The time an AI assistant asked to book (form `assistant`), which `lead.book` books. */
  requestedStart: z.iso.datetime().nullable(),
  pagePath: z.string().nullable(),
  campaign: campaignSchema.nullable(),
  source: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
  client: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  convertedAt: z.iso.datetime().nullable(),
  /** `visitor`: handed in through the site or its MCP server. `user`: typed in by a person. */
  createdBy: z.enum(['visitor', 'user']),
});
export type LeadDto = z.infer<typeof leadDto>;

export const fullName = (name: { firstName: string; lastName: string }): string =>
  `${name.firstName} ${name.lastName}`.trim();

/** Turns rows into what the admin is shown, with the names of their sources and clients. */
export async function toLeadDtos(
  tx: Parameters<typeof queries.leads.listLeads>[0],
  leads: readonly queries.leads.Lead[],
): Promise<LeadDto[]> {
  const sources = new Map(
    // Removed sources too: an enquiry or a client keeps naming the one it came from.
    (await queries.offer.allLeadSources(tx)).map((source) => [source.id, source.name]),
  );
  const clientIds = leads.flatMap((lead) => (lead.clientId === null ? [] : [lead.clientId]));
  const clients = await queries.clients.clientNames(tx, clientIds);
  return leads.map((lead) => {
    const sourceName = lead.leadSourceId === null ? undefined : sources.get(lead.leadSourceId);
    const client = lead.clientId === null ? undefined : clients.get(lead.clientId);
    return {
      id: lead.id,
      form: lead.form,
      status: lead.status,
      suspect: lead.suspect,
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      companyName: lead.companyName,
      message: lead.message,
      preferredDate: lead.preferredDate,
      requestedStart: lead.requestedStart?.toISOString() ?? null,
      pagePath: lead.pagePath,
      campaign: lead.campaign,
      source:
        lead.leadSourceId === null || sourceName === undefined
          ? null
          : { id: lead.leadSourceId, name: sourceName },
      client:
        lead.clientId === null || client === undefined
          ? null
          : { id: lead.clientId, name: fullName(client) },
      createdAt: lead.createdAt.toISOString(),
      convertedAt: lead.convertedAt?.toISOString() ?? null,
      createdBy:
        lead.createdByType === 'visitor' || lead.createdByType === 'mcp-public'
          ? 'visitor'
          : 'user',
    };
  });
}
