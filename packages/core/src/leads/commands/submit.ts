/**
 * A visitor hands in a form on the studio's public site (ADR 0045). It is the
 * one thing a visitor may write, and whatever becomes of it, the visitor hears
 * the same answer: a bot learns nothing from a thank-you it did not earn.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { sourceNamedBy } from '../domain/campaign.ts';
import { judgeSubmission, REPEAT_WINDOW_MS } from '../domain/spam.ts';
import { campaignSchema } from './dto.ts';

const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;

const optionalText = (max: number, code: string) =>
  z
    .string()
    .trim()
    .max(max, code)
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value));

export const leadSubmitInput = z.strictObject({
  form: z.enum(['contact', 'waiting-list']),
  name: z.string().trim().min(1, 'name_missing').max(200, 'name_too_long'),
  email: z.string().trim().max(254, 'email_invalid').pipe(z.email('email_invalid')),
  phone: optionalText(40, 'phone_too_long'),
  company: optionalText(200, 'company_too_long'),
  message: optionalText(5_000, 'message_too_long'),
  preferredDate: z.iso.date('date_invalid').nullable(),
  /** The address of the page the form stands on. */
  pagePath: z.string().max(500).regex(/^\//),
  campaign: campaignSchema.nullable(),
  /** What was in the field a person never sees. */
  hiddenField: z.string().max(2_000),
  /** Milliseconds from drawing the form to handing it in, as the route read the signed stamp; `null` if there was none. */
  filledInMs: z.int().nullable(),
});

export const leadSubmit = defineCommand({
  name: 'lead.submit',
  summary: 'Hand in an enquiry from a form on the studio’s public site.',
  input: leadSubmitInput,
  output: z.strictObject({ received: z.literal(true) }),
  permission: 'leads:edit',
  effect: 'write',
  exposure: { siteForm: true },
  // Nothing a visitor typed is kept in the audit log; a visitor leaves no entry anyway.
  redact: (input) => ({ form: input.form, pagePath: input.pagePath }),
  async handler(ctx, input) {
    // A person types an enquiry in with `lead.add`. This door is the site's alone.
    if (ctx.actor.kind !== 'visitor') throw new CommandError('forbidden', 'visitors_only');
    const { sender } = ctx.actor;
    const now = ctx.now;
    const key = emailKey(input.email) ?? input.email.toLowerCase();

    const sendsInLastHour =
      sender === undefined
        ? 0
        : await queries.leads.countFormSends(ctx.tx, sender, new Date(now.getTime() - HOUR_MS));
    // Every form counts towards the limit, whatever becomes of it, and no count is kept past a day.
    if (sender !== undefined) {
      await queries.leads.insertFormSend(ctx.tx, { studioId: ctx.studioId, sender, now });
      await queries.leads.forgetFormSends(ctx.tx, new Date(now.getTime() - DAY_MS));
    }

    const verdict = judgeSubmission(
      { name: input.name, email: input.email, phone: input.phone, message: input.message },
      {
        hiddenField: input.hiddenField,
        filledInMs: input.filledInMs,
        sendsInLastHour,
        sentRecently: await queries.leads.sentSince(
          ctx.tx,
          key,
          new Date(now.getTime() - REPEAT_WINDOW_MS),
        ),
        blocks: await queries.leads.listLeadBlocks(ctx.tx),
      },
    );
    if (verdict.action === 'drop') return { received: true as const };

    const source = sourceNamedBy(input.campaign, await queries.offer.listLeadSources(ctx.tx));
    const lead = await queries.leads.insertLead(ctx.tx, {
      studioId: ctx.studioId,
      form: input.form,
      suspect: verdict.suspect,
      name: input.name,
      email: input.email,
      emailKey: key,
      phone: input.phone,
      companyName: input.company,
      message: input.message,
      preferredDate: input.form === 'waiting-list' ? input.preferredDate : null,
      pagePath: input.pagePath,
      campaign: input.campaign,
      leadSourceId: source?.id ?? null,
      createdByType: 'visitor',
      createdById: 'anonymous',
      now,
    });
    ctx.entity('lead', lead.id);
    // A suspect enquiry waits in its own list; nobody is woken up for it.
    if (!verdict.suspect) {
      await ctx.emit('lead/received', { studioId: ctx.studioId, leadId: lead.id });
    }
    return { received: true as const };
  },
});
