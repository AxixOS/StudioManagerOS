/**
 * A client manages a booking by the link in its confirmation (ADR 0047): sees
 * it, cancels it, or moves it to another free time, until the booking type's
 * limit before the session. The token is the key; it opens one booking of one
 * studio and nothing else.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { localTimeOf } from '../../site/domain/schedule.ts';
import {
  changeableUntil,
  hashManageToken,
  MANAGE_TOKEN,
  mayChangeItself,
} from '../domain/manage.ts';
import { dayOf, freeSlots, isFree } from '../domain/slots.ts';
import { busyBetween, rulesOf, weeklyHours } from './busy.ts';

const DAY = 86_400_000;
const token = z.string().regex(MANAGE_TOKEN, 'link_invalid');

async function openBooking(tx: StudioTx, value: string) {
  const appointment = await queries.booking.findAppointmentByToken(tx, hashManageToken(value));
  if (appointment?.bookingTypeId == null) throw new CommandError('not_found', 'booking');
  const type = await queries.booking.findBookingType(tx, appointment.bookingTypeId);
  if (type === undefined) throw new CommandError('not_found', 'booking');
  return { appointment, type };
}

async function timeZoneOf(tx: StudioTx, studioId: string): Promise<string> {
  const studio = await queries.studios.currentStudio(tx, studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  return studio.timeZone;
}

export const bookingManage = defineCommand({
  name: 'booking.manage',
  summary: 'Show a client their booking by its link, with the times it could move to.',
  input: z.strictObject({
    token,
    day: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  }),
  output: z.strictObject({
    name: z.string(),
    local: z.string(),
    location: z.string().nullable(),
    status: z.enum(['confirmed', 'cancelled']),
    mayChange: z.boolean(),
    changeableUntil: z.string(),
    days: z.array(z.strictObject({ day: z.string(), free: z.int() })),
    times: z.array(z.strictObject({ start: z.iso.datetime(), local: z.string() })),
  }),
  permission: 'booking:read',
  effect: 'read',
  exposure: { site: true },
  async handler(ctx, input) {
    const { appointment, type } = await openBooking(ctx.tx, input.token);
    const timeZone = await timeZoneOf(ctx.tx, ctx.studioId);
    const mayChange =
      appointment.status === 'confirmed' &&
      mayChangeItself(appointment.startsAt, type.cancelUntilHours, ctx.now);
    let days: { day: string; free: number }[] = [];
    let times: { start: string; local: string }[] = [];
    if (mayChange) {
      const rules = rulesOf(type);
      const span = Math.min(rules.horizonDays, 42);
      const slots = freeSlots({
        rules,
        bookingTypeId: type.id,
        hours: await weeklyHours(ctx.tx),
        timeZone,
        now: ctx.now,
        busy: await busyBetween(
          ctx.tx,
          ctx.now,
          new Date(ctx.now.getTime() + (span + 2) * DAY),
          appointment.id,
        ),
        from: dayOf(ctx.now, timeZone),
        to: dayOf(new Date(ctx.now.getTime() + span * DAY), timeZone),
      });
      const count = new Map<string, number>();
      for (const slot of slots)
        count.set(slot.local.slice(0, 10), (count.get(slot.local.slice(0, 10)) ?? 0) + 1);
      days = [...count.entries()].map(([day, free]) => ({ day, free }));
      times = slots
        .filter((slot) => input.day !== undefined && slot.local.startsWith(`${input.day}T`))
        .map((slot) => ({ start: slot.start.toISOString(), local: slot.local.slice(11, 16) }));
    }
    return {
      name: type.name,
      local: localTimeOf(appointment.startsAt, timeZone).slice(0, 16),
      location: appointment.location,
      status: appointment.status,
      mayChange,
      changeableUntil: localTimeOf(
        changeableUntil(appointment.startsAt, type.cancelUntilHours),
        timeZone,
      ).slice(0, 16),
      days,
      times,
    };
  },
});

export const bookingCancelOwn = defineCommand({
  name: 'booking.cancel-own',
  summary: 'A client cancels their own booking by its link, while the booking type allows it.',
  input: z.strictObject({ token }),
  output: z.strictObject({ cancelled: z.literal(true) }),
  permission: 'booking:edit',
  effect: 'write',
  exposure: { siteForm: true },
  redact: () => ({}),
  async handler(ctx, input) {
    if (ctx.actor.kind !== 'visitor') throw new CommandError('forbidden', 'visitors_only');
    const { appointment, type } = await openBooking(ctx.tx, input.token);
    if (!mayChangeItself(appointment.startsAt, type.cancelUntilHours, ctx.now)) {
      throw new CommandError('conflict', 'too_late_to_change');
    }
    const cancelled = await queries.booking.cancelAppointment(
      ctx.tx,
      appointment.id,
      'visitor',
      ctx.now,
    );
    if (cancelled === undefined) throw new CommandError('conflict', 'not_confirmed');
    ctx.entity('appointment', cancelled.id);
    await ctx.emit('booking/cancelled', { studioId: ctx.studioId, appointmentId: cancelled.id });
    return { cancelled: true as const };
  },
});

export const bookingMoveOwn = defineCommand({
  name: 'booking.move-own',
  summary:
    'A client moves their own booking to another free time by its link, while the booking type allows it.',
  input: z.strictObject({ token, start: z.iso.datetime('slot_invalid') }),
  output: z.strictObject({ moved: z.literal(true) }),
  permission: 'booking:edit',
  effect: 'write',
  exposure: { siteForm: true },
  redact: (input) => ({ start: input.start }),
  async handler(ctx, input) {
    if (ctx.actor.kind !== 'visitor') throw new CommandError('forbidden', 'visitors_only');
    const { appointment, type } = await openBooking(ctx.tx, input.token);
    if (
      appointment.status !== 'confirmed' ||
      !mayChangeItself(appointment.startsAt, type.cancelUntilHours, ctx.now)
    ) {
      throw new CommandError('conflict', 'too_late_to_change');
    }
    const timeZone = await timeZoneOf(ctx.tx, ctx.studioId);
    const start = new Date(input.start);
    const end = new Date(start.getTime() + type.durationMinutes * 60_000);
    await queries.booking.lockAppointments(ctx.tx, ctx.studioId);
    const free = isFree(
      {
        rules: rulesOf(type),
        bookingTypeId: type.id,
        hours: await weeklyHours(ctx.tx),
        timeZone,
        now: ctx.now,
        busy: await busyBetween(
          ctx.tx,
          new Date(start.getTime() - DAY),
          new Date(end.getTime() + DAY),
          appointment.id,
        ),
      },
      start,
    );
    if (!free) throw new CommandError('conflict', 'slot_unavailable');
    const moved = await queries.booking.moveAppointment(
      ctx.tx,
      appointment.id,
      { startsAt: start, endsAt: end },
      ctx.now,
    );
    if (moved === undefined) throw new CommandError('conflict', 'not_confirmed');
    ctx.entity('appointment', moved.id);
    await ctx.emit('booking/moved', { studioId: ctx.studioId, appointmentId: moved.id });
    return { moved: true as const };
  },
});
