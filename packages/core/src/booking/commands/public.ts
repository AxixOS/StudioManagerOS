/**
 * Booking on the studio's public site (ADR 0047). A visitor reads the free
 * times, and books one with a form. The server asks the same function again
 * before it writes anything, inside a transaction that holds the studio's
 * appointments still, and books only a time that is free at that moment.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { emailKey } from '../../clients/domain/keys.ts';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { campaignSchema } from '../../leads/commands/dto.ts';
import { judgeSubmission, REPEAT_WINDOW_MS } from '../../leads/domain/spam.ts';
import { localTimeOf } from '../../site/domain/schedule.ts';
import { dayOf, freeSlots } from '../domain/slots.ts';
import { bookableTypes, busyBetween, busyTimesAreFresh, rulesOf, weeklyHours } from './busy.ts';
import { bookableType, clientFor, freeNow } from './booking-steps.ts';

const DAY = 86_400_000;
/** How many days the booking page lists at once. */
const DAYS_SHOWN = 42;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const publicType = z.strictObject({
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  durationMinutes: z.int(),
  location: z.string().nullable(),
  price: z.strictObject({ amountMinor: z.int(), currency: z.string() }).nullable(),
});

export const bookingAvailability = defineCommand({
  name: 'booking.availability',
  summary: 'Show the booking types a visitor can book, and the free days and times of one of them.',
  input: z.strictObject({
    typeKey: z.string().max(80).optional(),
    day: z.string().regex(DAY_PATTERN).optional(),
  }),
  output: z.strictObject({
    timeZone: z.string(),
    types: z.array(publicType),
    /** The chosen type, if the key named one. */
    chosen: z.string().nullable(),
    /** Days with at least one free time, on the studio's clock. */
    days: z.array(z.strictObject({ day: z.string(), free: z.int() })),
    /** The free times of the chosen day. */
    times: z.array(z.strictObject({ start: z.iso.datetime(), local: z.string() })),
  }),
  permission: 'booking:read',
  effect: 'read',
  exposure: { site: true, mcpPublic: true },
  async handler(ctx, { typeKey, day }) {
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    const offered = await bookableTypes(ctx.tx);
    const types = offered.map(({ type, key }) => ({
      key,
      name: type.name,
      description: type.description,
      durationMinutes: type.durationMinutes,
      location: type.location,
      price:
        type.amountMinor === null || type.currency === null
          ? null
          : { amountMinor: type.amountMinor, currency: type.currency },
    }));
    const chosen = offered.find((entry) => entry.key === typeKey);
    // Without trustworthy busy times nothing is offered: no time that may be taken (ADR 0048).
    if (chosen === undefined || !(await busyTimesAreFresh(ctx.tx, ctx.now))) {
      return { timeZone: studio.timeZone, types, chosen: chosen?.key ?? null, days: [], times: [] };
    }
    const rules = rulesOf(chosen.type);
    const span = Math.min(rules.horizonDays, DAYS_SHOWN);
    const from = dayOf(ctx.now, studio.timeZone);
    const to = dayOf(new Date(ctx.now.getTime() + span * DAY), studio.timeZone);
    const busy = await busyBetween(
      ctx.tx,
      new Date(ctx.now.getTime() - DAY),
      new Date(ctx.now.getTime() + (span + 2) * DAY),
    );
    const slots = freeSlots({
      rules,
      bookingTypeId: chosen.type.id,
      hours: await weeklyHours(ctx.tx),
      timeZone: studio.timeZone,
      now: ctx.now,
      busy,
      from,
      to,
    });
    const days = new Map<string, number>();
    for (const slot of slots)
      days.set(slot.local.slice(0, 10), (days.get(slot.local.slice(0, 10)) ?? 0) + 1);
    return {
      timeZone: studio.timeZone,
      types,
      chosen: chosen.key,
      days: [...days.entries()].map(([each, free]) => ({ day: each, free })),
      times: slots
        .filter((slot) => slot.local.startsWith(`${day ?? ''}T`))
        .map((slot) => ({ start: slot.start.toISOString(), local: slot.local.slice(11, 16) })),
    };
  },
});

const optionalText = (max: number, code: string) =>
  z
    .string()
    .trim()
    .max(max, code)
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value));

export const bookingRequestInput = z.strictObject({
  typeKey: z.string().max(80),
  start: z.iso.datetime('slot_invalid'),
  name: z.string().trim().min(1, 'name_missing').max(200, 'name_too_long'),
  email: z.string().trim().max(254, 'email_invalid').pipe(z.email('email_invalid')),
  phone: optionalText(40, 'phone_too_long'),
  message: optionalText(5_000, 'message_too_long'),
  /** The address of the page the booking was made on. */
  pagePath: z.string().max(500).regex(/^\//),
  campaign: campaignSchema.nullable(),
  hiddenField: z.string().max(2_000),
  filledInMs: z.int().nullable(),
});

export const bookingRequest = defineCommand({
  name: 'booking.request',
  summary: 'Book a free time on the studio’s public site.',
  input: bookingRequestInput,
  output: z.strictObject({ booked: z.literal(true) }),
  permission: 'booking:edit',
  effect: 'write',
  exposure: { siteForm: true },
  // Nothing a visitor typed is kept in the audit log; a visitor leaves no entry anyway.
  redact: (input) => ({ typeKey: input.typeKey, start: input.start }),
  async handler(ctx, input) {
    if (ctx.actor.kind !== 'visitor') throw new CommandError('forbidden', 'visitors_only');
    const { sender } = ctx.actor;
    const now = ctx.now;
    const key = emailKey(input.email) ?? input.email.toLowerCase();
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');

    // The spam rules of an enquiry hold for a booking too (ADR 0045).
    const sendsInLastHour =
      sender === undefined
        ? 0
        : await queries.leads.countFormSends(ctx.tx, sender, new Date(now.getTime() - 3_600_000));
    if (sender !== undefined) {
      await queries.leads.insertFormSend(ctx.tx, { studioId: ctx.studioId, sender, now });
    }
    const verdict = judgeSubmission(
      { name: input.name, email: input.email, phone: input.phone, message: input.message },
      {
        hiddenField: input.hiddenField,
        filledInMs: input.filledInMs,
        sendsInLastHour,
        // Only an earlier booking counts: somebody who wrote first and then books is one person, not a repeat.
        sentRecently: await queries.leads.sentSince(
          ctx.tx,
          key,
          new Date(now.getTime() - REPEAT_WINDOW_MS),
          'booking',
        ),
        blocks: await queries.leads.listLeadBlocks(ctx.tx),
      },
    );
    if (verdict.action === 'drop') return { booked: true as const };

    const chosen = await bookableType(ctx.tx, input.typeKey);
    const start = new Date(input.start);
    // Asked again on the server, with the studio's appointments held still (ADR 0047).
    const end = await freeNow(ctx.tx, ctx.studioId, chosen, start, now);

    // An unknown booker becomes a client, and the booking an enquiry that became one.
    const client = await clientFor(ctx.tx, {
      studioId: ctx.studioId,
      name: input.name,
      email: input.email,
      phone: input.phone,
      createdByType: 'visitor',
      createdById: 'anonymous',
      now,
    });
    const lead = await queries.leads.insertLead(ctx.tx, {
      studioId: ctx.studioId,
      form: 'booking',
      suspect: verdict.suspect,
      name: input.name,
      email: input.email,
      emailKey: key,
      phone: input.phone,
      companyName: null,
      message: input.message,
      preferredDate: localTimeOf(start, studio.timeZone).slice(0, 10),
      pagePath: input.pagePath,
      campaign: input.campaign,
      leadSourceId: null,
      createdByType: 'visitor',
      createdById: 'anonymous',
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
      title: `${chosen.type.name}: ${input.name}`,
      startsAt: start,
      endsAt: end,
      location: chosen.type.location,
      notes: input.message,
      source: 'booking',
      manageTokenHash: null,
      createdByType: 'visitor',
      createdById: 'anonymous',
      now,
    });
    ctx.entity('appointment', appointment.id);
    await ctx.emit('booking/confirmed', { studioId: ctx.studioId, appointmentId: appointment.id });
    return { booked: true as const };
  },
});
