/**
 * What the email that tells a studio about a new enquiry needs (ADR 0045),
 * loaded by the jobs app inside the studio's context. It names the form, the
 * page and who wrote, and leads to the enquiry. It never carries the message:
 * an enquiry's words stay in the admin.
 */
import { LEAD_FORMS, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';

export const leadNotification = defineCommand({
  name: 'lead.notification',
  summary: 'Load what the email telling the studio about a new enquiry needs.',
  input: z.strictObject({ leadId: z.uuid() }),
  output: z.strictObject({
    leadId: z.uuid(),
    studioSlug: z.string(),
    studioName: z.string(),
    locale: localeSchema,
    timeZone: z.string(),
    /** Every owner of the studio. */
    to: z.array(z.email()),
    form: z.enum(LEAD_FORMS),
    name: z.string(),
    pagePath: z.string().nullable(),
    receivedAt: z.iso.datetime(),
    /** `false` when there is nobody to tell any more: the enquiry was marked as spam or put away. */
    deliverable: z.boolean(),
  }),
  permission: 'leads:notify',
  effect: 'read',
  async handler(ctx, { leadId }) {
    const lead = await queries.leads.findLead(ctx.tx, leadId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (lead === undefined || studio === undefined) throw new CommandError('not_found', 'lead');
    const owners = (await queries.members.listMembers(ctx.tx))
      .filter((member) => member.role === 'owner')
      .map((member) => member.email);
    return {
      leadId: lead.id,
      studioSlug: studio.slug,
      studioName: studio.name,
      locale: localeSchema.catch('en').parse(studio.defaultLocale),
      timeZone: studio.timeZone,
      to: owners,
      form: lead.form,
      name: lead.name,
      pagePath: lead.pagePath,
      receivedAt: lead.createdAt.toISOString(),
      deliverable: !lead.suspect && lead.status !== 'archived' && owners.length > 0,
    };
  },
});
