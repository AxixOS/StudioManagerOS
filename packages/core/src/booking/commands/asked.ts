/**
 * A time asked for, and the studio booking it (ADR 0057). A customer's AI
 * assistant, through the studio's public MCP server, asks for a free time of
 * a booking type: that is an enquiry with the time it asked for, and nothing
 * is booked. The studio books it from the enquiry, as a proposal, and only
 * then is the client told.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { emailKey } from '../../clients/domain/keys.ts';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { judgeContent, REPEAT_WINDOW_MS } from '../../leads/domain/spam.ts';
import { localTimeOf } from '../../site/domain/schedule.ts';
import { bookableType, clientFor, freeNow } from './booking-steps.ts';
import { bookableTypes } from './busy.ts';

const HOUR = 3_600_000;

const optionalText = (max: number, code: string) =>
  z
    .string()
    .trim()
    .max(max, code)
    .nullable()
    .default(null)
    .transform((value) => (value === null || value === '' ? null : value));

export const bookingAsk = defineCommand({
  name: 'booking.ask',
  summary:
    'Ask the studio for a free time of one of its booking types, for a named person. Nothing is booked: the studio books it, or not, and then writes to the person.',
  input: z.strictObject({
    typeKey: z.string().max(80),
    start: z.iso.datetime('slot_invalid'),
    name: z.string().trim().min(1, 'name_missing').max(200, 'name_too_long'),
    email: z.string().trim().max(254, 'email_invalid').pipe(z.email('email_invalid')),
    phone: optionalText(40, 'phone_too_long'),
    message: optionalText(5_000, 'message_too_long'),
  }),
  output: z.strictObject({ asked: z.literal(true) }),
  permission: 'booking:edit',
  effect: 'write',
  exposure: { mcpPublic: true },
  // What somebody's assistant sent is not kept in the audit log.
  redact: (input) => ({ typeKey: input.typeKey, start: input.start }),
  async handler(ctx, input) {
    if (ctx.actor.kind !== 'mcp-public') throw new CommandError('forbidden', 'assistants_only');
    const { sender } = ctx.actor;
    const now = ctx.now;
    const settings = await queries.site.findSiteSettings(ctx.tx);
    if (settings?.answersAssistants === false)
      throw new CommandError('forbidden', 'assistants_off');

    // The rules of an enquiry hold, but those of a form (its hidden field, its stamp) do not apply.
    const key = emailKey(input.email) ?? input.email.toLowerCase();
    const sendsInLastHour =
      sender === undefined
        ? 0
        : await queries.leads.countFormSends(ctx.tx, sender, new Date(now.getTime() - HOUR));
    if (sender !== undefined) {
      await queries.leads.insertFormSend(ctx.tx, { studioId: ctx.studioId, sender, now });
    }
    const verdict = judgeContent(
      { name: input.name, email: input.email, phone: input.phone, message: input.message },
      {
        sendsInLastHour,
        sentRecently: await queries.leads.sentSince(
          ctx.tx,
          key,
          new Date(now.getTime() - REPEAT_WINDOW_MS),
          'assistant',
        ),
        blocks: await queries.leads.listLeadBlocks(ctx.tx),
      },
    );
    // Whatever the rules decide, the answer is the same (ADR 0045).
    if (verdict.action === 'drop') return { asked: true as const };

    const chosen = await bookableType(ctx.tx, input.typeKey);
    const start = new Date(input.start);
    await freeNow(ctx.tx, ctx.studioId, chosen, start, now);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const lead = await queries.leads.insertLead(ctx.tx, {
      studioId: ctx.studioId,
      form: 'assistant',
      suspect: verdict.suspect,
      name: input.name,
      email: input.email,
      emailKey: key,
      phone: input.phone,
      companyName: null,
      message: input.message,
      preferredDate: localTimeOf(start, studio?.timeZone ?? 'UTC').slice(0, 10),
      pagePath: null,
      campaign: null,
      leadSourceId: null,
      requestedStart: start,
      requestedTypeId: chosen.type.id,
      createdByType: 'mcp-public',
      createdById: 'anonymous',
      now,
    });
    if (!verdict.suspect) {
      await ctx.emit('lead/received', { studioId: ctx.studioId, leadId: lead.id });
    }
    return { asked: true as const };
  },
});

async function askedOf(tx: Parameters<typeof queries.leads.lockLead>[0], leadId: string) {
  const lead = await queries.leads.lockLead(tx, leadId);
  if (lead === undefined) throw new CommandError('not_found', 'lead');
  if (lead.requestedStart === null || lead.requestedTypeId === null) {
    throw new CommandError('conflict', 'nothing_asked');
  }
  if (lead.status === 'converted') throw new CommandError('conflict', 'lead_converted');
  // The type may have been removed, or taken off the booking page, since it was asked for.
  const chosen = (await bookableTypes(tx)).find((entry) => entry.type.id === lead.requestedTypeId);
  if (chosen === undefined) throw new CommandError('not_found', 'booking_type');
  return { lead, chosen, start: lead.requestedStart };
}

export const leadBook = defineCommand({
  name: 'lead.book',
  summary:
    'Book the time an enquiry asked for: the client is made, the appointment is in the calendar, and the confirmation goes to the person.',
  input: z.strictObject({ leadId: z.uuid() }),
  output: z.strictObject({ appointmentId: z.uuid() }),
  permission: 'booking:edit',
  effect: 'send',
  async preview(ctx, { leadId }) {
    const { lead, chosen, start } = await askedOf(ctx.tx, leadId);
    return {
      facts: [
        { key: 'name', value: lead.name },
        { key: 'email', value: lead.email },
        { key: 'type', value: chosen.type.name },
        { key: 'starts', value: start.toISOString() },
        { key: 'minutes', value: String(chosen.type.durationMinutes) },
      ],
    };
  },
  async handler(ctx, { leadId }) {
    const { lead, chosen, start } = await askedOf(ctx.tx, leadId);
    const now = ctx.now;
    // Free when it was asked for is not free now: asked again, with the appointments held still.
    const end = await freeNow(ctx.tx, ctx.studioId, chosen, start, now);
    const client = await clientFor(ctx.tx, {
      studioId: ctx.studioId,
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      createdByType: ctx.actor.kind,
      createdById: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.kind,
      now,
    });
    await queries.leads.updateLead(
      ctx.tx,
      lead.id,
      { status: 'converted', clientId: client.id, convertedAt: now },
      now,
    );
    const appointment = await queries.booking.insertAppointment(ctx.tx, {
      studioId: ctx.studioId,
      bookingTypeId: chosen.type.id,
      clientId: client.id,
      leadId: lead.id,
      title: `${chosen.type.name}: ${lead.name}`,
      startsAt: start,
      endsAt: end,
      location: chosen.type.location,
      notes: lead.message,
      source: 'booking',
      manageTokenHash: null,
      createdByType: ctx.actor.kind,
      createdById: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.kind,
      now,
    });
    ctx.entity('lead', lead.id);
    ctx.entity('appointment', appointment.id);
    await ctx.emit('booking/confirmed', { studioId: ctx.studioId, appointmentId: appointment.id });
    return { appointmentId: appointment.id };
  },
});
