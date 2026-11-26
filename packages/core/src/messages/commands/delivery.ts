/**
 * The jobs app's side of a sequence (ADR 0059): enrolling whoever a trigger
 * names, preparing a send that is due (settling it at once when something
 * stops it), and recording it as sent with what was sent. The email itself is
 * sent by the job between the two, sent first and recorded after.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { plannedSends } from '../domain/sequences.ts';
import { fillTemplate, type MessageValues } from '../domain/templates.ts';

export const sequenceEnroll = defineCommand({
  name: 'sequence.enroll',
  summary: 'Enroll whoever a booking or an enquiry names in every switched-on sequence for it.',
  input: z.discriminatedUnion('trigger', [
    z.strictObject({ trigger: z.literal('booking-confirmed'), appointmentId: z.uuid() }),
    z.strictObject({ trigger: z.literal('enquiry-received'), leadId: z.uuid() }),
  ]),
  output: z.strictObject({ sendIds: z.array(z.uuid()) }),
  permission: 'messages:deliver',
  effect: 'write',
  async handler(ctx, input) {
    let who: { clientId: string | null; leadId: string | null; appointmentId: string | null };
    let sessionStartsAt: Date | null = null;
    let triggerKey: string;
    if (input.trigger === 'booking-confirmed') {
      const appointment = await queries.booking.findAppointment(ctx.tx, input.appointmentId);
      if (appointment === undefined) throw new CommandError('not_found', 'appointment');
      if (appointment.clientId === null) return { sendIds: [] };
      who = { clientId: appointment.clientId, leadId: null, appointmentId: appointment.id };
      sessionStartsAt = appointment.startsAt;
      triggerKey = `booking:${appointment.id}`;
    } else {
      const lead = await queries.leads.findLead(ctx.tx, input.leadId);
      if (lead === undefined) throw new CommandError('not_found', 'lead');
      who = { clientId: lead.clientId ?? null, leadId: lead.id, appointmentId: null };
      triggerKey = `lead:${lead.id}`;
    }
    const sendIds: string[] = [];
    for (const sequence of await queries.messages.enabledSequencesFor(ctx.tx, input.trigger)) {
      const enrollment = await queries.messages.insertEnrollment(ctx.tx, {
        studioId: ctx.studioId,
        sequenceId: sequence.id,
        ...who,
        triggerKey,
        triggeredAt: ctx.now,
      });
      if (enrollment === undefined) continue;
      const planned = plannedSends(
        sequence.steps,
        { triggeredAt: ctx.now, sessionStartsAt },
        ctx.now,
      );
      const sends = await queries.messages.insertSends(
        ctx.tx,
        planned.map((send) => ({
          studioId: ctx.studioId,
          enrollmentId: enrollment.id,
          stepKey: send.stepKey,
          templateId: send.templateId,
          dueAt: send.dueAt,
        })),
      );
      for (const send of sends) {
        await ctx.emit('sequence/send.planned', { studioId: ctx.studioId, sendId: send.id });
        sendIds.push(send.id);
      }
      ctx.entity('sequence-enrollment', enrollment.id);
    }
    return { sendIds };
  },
});

const delivery = z.strictObject({
  status: z.literal('deliver'),
  sendId: z.uuid(),
  approvalId: z.uuid(),
  kind: z.enum(['service', 'marketing']),
  locale: z.enum(['de', 'en']),
  to: z.string(),
  clientId: z.uuid().nullable(),
  studioName: z.string(),
  /** The studio's own site, where the unsubscribe page is; `null` while it has no host. */
  studioHost: z.string().nullable(),
  /** The studio's verified sending domain, or `null`: then the platform's address sends. */
  fromDomain: z.string().nullable(),
  subject: z.string(),
  paragraphs: z.array(z.string()),
});

export const sequencePrepare = defineCommand({
  name: 'sequence.prepare',
  summary:
    'Prepare a due send of a sequence: what goes to whom, or settle it at once with why it does not go.',
  input: z.strictObject({ sendId: z.uuid() }),
  output: z.union([
    delivery,
    z.strictObject({ status: z.literal('early'), dueAt: z.iso.datetime() }),
    z.strictObject({ status: z.literal('settled'), outcome: z.string() }),
  ]),
  permission: 'messages:deliver',
  effect: 'write',
  async handler(ctx, { sendId }) {
    const send = await queries.messages.lockSend(ctx.tx, sendId);
    if (send === undefined) throw new CommandError('not_found', 'send');
    ctx.entity('sequence-send', send.id);
    if (send.settledAt !== null) return { status: 'settled' as const, outcome: send.outcome ?? '' };
    if (send.dueAt > ctx.now) return { status: 'early' as const, dueAt: send.dueAt.toISOString() };
    const stop = async (outcome: string) => {
      await queries.messages.settleSend(ctx.tx, send.id, outcome, ctx.now);
      return { status: 'settled' as const, outcome };
    };

    const enrollment = await queries.messages.findEnrollment(ctx.tx, send.enrollmentId);
    if (enrollment === undefined) throw new CommandError('not_found', 'enrollment');
    const sequence = await queries.messages.findSequence(ctx.tx, enrollment.sequenceId);
    if (sequence?.enabledApprovalId == null || sequence.archivedAt !== null) {
      return stop('approval-withdrawn');
    }
    const template = await queries.messages.findTemplate(ctx.tx, send.templateId);
    if (template === undefined || template.archivedAt !== null) return stop('template-gone');
    const appointment =
      enrollment.appointmentId === null
        ? undefined
        : await queries.booking.findAppointment(ctx.tx, enrollment.appointmentId);
    if (appointment?.status === 'cancelled') return stop('booking-cancelled');

    const client =
      enrollment.clientId === null
        ? undefined
        : await queries.clients.findClient(ctx.tx, enrollment.clientId);
    const lead =
      enrollment.leadId === null
        ? undefined
        : await queries.leads.findLead(ctx.tx, enrollment.leadId);
    if (template.kind === 'marketing') {
      // The existing-customer exception (plan decision 21): a client, who booked or was invoiced,
      // and who has not unsubscribed.
      if (client === undefined) return stop('not-a-client');
      if (client.marketingOptOutAt !== null) return stop('unsubscribed');
      if (!(await queries.messages.isExistingClient(ctx.tx, client.id)))
        return stop('not-a-client');
    }
    const to = client?.email ?? lead?.email ?? null;
    if (emailKey(to) === null || to === null) return stop('no-address');

    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const locale: 'de' | 'en' = template.locale === 'de' ? 'de' : 'en';
    const tag = locale === 'de' ? 'de-AT' : 'en-GB';
    const zone = studio?.timeZone ?? 'UTC';
    const type =
      appointment?.bookingTypeId == null
        ? undefined
        : await queries.booking.findBookingType(ctx.tx, appointment.bookingTypeId);
    const fullName =
      client === undefined ? (lead?.name ?? '') : `${client.firstName} ${client.lastName}`.trim();
    const values: MessageValues = {
      'client-name': fullName,
      'client-first-name': client?.firstName ?? fullName.split(' ')[0] ?? '',
      'studio-name': studio?.name ?? '',
      'session-date':
        appointment === undefined
          ? null
          : new Intl.DateTimeFormat(tag, { dateStyle: 'long', timeZone: zone }).format(
              appointment.startsAt,
            ),
      'session-time':
        appointment === undefined
          ? null
          : new Intl.DateTimeFormat(tag, { timeStyle: 'short', timeZone: zone }).format(
              appointment.startsAt,
            ),
      'session-type': type?.name ?? appointment?.title ?? null,
    };
    const filled = fillTemplate(template, values);
    if ('missing' in filled) return stop('missing-field');
    const domain = await queries.messages.studioDomain(ctx.tx);
    return {
      status: 'deliver' as const,
      sendId: send.id,
      approvalId: sequence.enabledApprovalId,
      kind: template.kind,
      locale,
      to,
      clientId: client?.id ?? null,
      studioName: studio?.name ?? '',
      studioHost: (await queries.site.findPrimaryHost(ctx.tx)) ?? null,
      fromDomain: domain?.status === 'verified' ? domain.domain : null,
      subject: filled.subject,
      paragraphs: filled.paragraphs,
    };
  },
});

export const sequenceSettle = defineCommand({
  name: 'sequence.settle',
  summary: 'Record a send of a sequence as sent, with what went out and how it can be answered.',
  input: z.strictObject({
    sendId: z.uuid(),
    unsubscribeTokenHash: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .nullable(),
    replyTokenHash: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .nullable(),
    from: z.string().max(320),
    to: z.string().max(320),
    subject: z.string().max(500),
    text: z.string().max(100_000),
  }),
  output: z.strictObject({ settled: z.boolean() }),
  permission: 'messages:deliver',
  effect: 'write',
  // What was sent is kept in the client's thread; the audit keeps that it was.
  redact: (input) => ({ sendId: input.sendId }),
  async handler(ctx, input) {
    const send = await queries.messages.lockSend(ctx.tx, input.sendId);
    if (send === undefined) throw new CommandError('not_found', 'send');
    if (send.settledAt !== null) return { settled: false };
    const enrollment = await queries.messages.findEnrollment(ctx.tx, send.enrollmentId);
    if (input.unsubscribeTokenHash !== null) {
      await queries.messages.keepUnsubscribeHash(ctx.tx, send.id, input.unsubscribeTokenHash);
    }
    if (enrollment?.clientId != null) {
      if (input.replyTokenHash !== null) {
        await queries.messages.keepMailAddress(ctx.tx, {
          studioId: ctx.studioId,
          clientId: enrollment.clientId,
          tokenHash: input.replyTokenHash,
        });
      }
      await queries.messages.insertMessage(ctx.tx, {
        studioId: ctx.studioId,
        clientId: enrollment.clientId,
        direction: 'out',
        fromAddress: input.from,
        toAddress: input.to,
        subject: input.subject,
        text: input.text,
        sendId: send.id,
        at: ctx.now,
      });
    }
    await queries.messages.settleSend(ctx.tx, send.id, 'sent', ctx.now);
    ctx.entity('sequence-send', send.id);
    return { settled: true };
  },
});

export const sequenceDue = defineCommand({
  name: 'sequence.due',
  summary: 'List the sends of sequences that are due and not settled, for the sweep.',
  input: z.strictObject({}),
  output: z.strictObject({ sendIds: z.array(z.uuid()) }),
  permission: 'messages:deliver',
  effect: 'read',
  async handler(ctx) {
    return { sendIds: (await queries.messages.dueSends(ctx.tx, ctx.now)).map((send) => send.id) };
  },
});
