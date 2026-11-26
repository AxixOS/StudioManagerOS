/**
 * The studio's calendar (ADR 0047): what is on between two days, an
 * appointment entered by hand, and cancelling or moving one. Nothing here is
 * open to the public: the old system's open calendar feeds do not come back.
 */
import { APPOINTMENT_SOURCES, APPOINTMENT_STATUSES, queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { nameOf } from '../../clients/commands/dto.ts';

export const appointmentDto = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  location: z.string().nullable(),
  notes: z.string().nullable(),
  status: z.enum(APPOINTMENT_STATUSES),
  source: z.enum(APPOINTMENT_SOURCES),
  bookingTypeId: z.uuid().nullable(),
  client: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
});
export type AppointmentDto = z.infer<typeof appointmentDto>;

export async function toAppointmentDtos(
  tx: Parameters<typeof queries.booking.findAppointment>[0],
  appointments: readonly queries.booking.Appointment[],
): Promise<AppointmentDto[]> {
  const names = await queries.clients.clientNames(
    tx,
    appointments.flatMap((a) => (a.clientId === null ? [] : [a.clientId])),
  );
  return appointments.map((a) => {
    const name = a.clientId === null ? undefined : names.get(a.clientId);
    return {
      id: a.id,
      title: a.title,
      startsAt: a.startsAt.toISOString(),
      endsAt: a.endsAt.toISOString(),
      location: a.location,
      notes: a.notes,
      status: a.status,
      source: a.source,
      bookingTypeId: a.bookingTypeId,
      client:
        a.clientId === null || name === undefined ? null : { id: a.clientId, name: nameOf(name) },
    };
  });
}

const MAX_RANGE_DAYS = 62;

export const appointmentList = defineCommand({
  name: 'appointment.list',
  summary: 'Show what is in the studio’s calendar between two moments, cancelled appointments too.',
  input: z
    .strictObject({ from: z.iso.datetime(), to: z.iso.datetime() })
    .refine((range) => range.from < range.to, { message: 'ends_before_it_starts', path: ['to'] })
    .refine(
      (range) => Date.parse(range.to) - Date.parse(range.from) <= MAX_RANGE_DAYS * 86_400_000,
      {
        message: 'range_too_long',
        path: ['to'],
      },
    ),
  output: z.strictObject({
    appointments: z.array(appointmentDto),
    blocked: z.array(
      z.strictObject({
        id: z.uuid(),
        startsAt: z.iso.datetime(),
        endsAt: z.iso.datetime(),
        note: z.string().nullable(),
      }),
    ),
  }),
  permission: 'booking:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, { from, to }) {
    const start = new Date(from);
    const end = new Date(to);
    const appointments = await queries.booking.appointmentsBetween(ctx.tx, start, end, {
      withCancelled: true,
    });
    return {
      appointments: await toAppointmentDtos(ctx.tx, appointments),
      blocked: (await queries.booking.blockedBetween(ctx.tx, start, end)).map((block) => ({
        id: block.id,
        startsAt: block.startsAt.toISOString(),
        endsAt: block.endsAt.toISOString(),
        note: block.note,
      })),
    };
  },
});

export const appointmentAdd = defineCommand({
  name: 'appointment.add',
  summary: 'Put an appointment in the calendar by hand, for a client or for nobody in particular.',
  input: z
    .strictObject({
      title: z.string().trim().min(1, 'name_missing').max(200, 'name_too_long'),
      startsAt: z.iso.datetime(),
      endsAt: z.iso.datetime(),
      location: z.string().trim().max(200, 'location_too_long').nullable(),
      notes: z.string().trim().max(5_000, 'notes_too_long').nullable(),
      clientId: z.uuid().nullable(),
    })
    .refine((a) => a.startsAt < a.endsAt, { message: 'ends_before_it_starts', path: ['endsAt'] }),
  output: appointmentDto,
  permission: 'booking:edit',
  effect: 'write',
  // The assistant may prepare an appointment; a person puts it in the calendar (ADR 0056).
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  async preview(ctx, input) {
    const client =
      input.clientId === null
        ? undefined
        : await queries.clients.findClient(ctx.tx, input.clientId);
    if (input.clientId !== null && client === undefined) {
      throw new CommandError('not_found', 'client');
    }
    return {
      facts: [
        { key: 'title', value: input.title },
        { key: 'starts', value: input.startsAt },
        { key: 'ends', value: input.endsAt },
        { key: 'client', value: client === undefined ? '' : nameOf(client) },
        { key: 'location', value: input.location ?? '' },
      ],
    };
  },
  async handler(ctx, input) {
    if (input.clientId !== null) {
      const client = await queries.clients.findClient(ctx.tx, input.clientId);
      if (client === undefined || client.deletedAt !== null)
        throw new CommandError('not_found', 'client');
    }
    const appointment = await queries.booking.insertAppointment(ctx.tx, {
      studioId: ctx.studioId,
      bookingTypeId: null,
      clientId: input.clientId,
      leadId: null,
      title: input.title,
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
      location: input.location === '' ? null : input.location,
      notes: input.notes === '' ? null : input.notes,
      source: 'manual',
      manageTokenHash: null,
      createdByType: ctx.actor.kind,
      createdById: actorId(ctx.actor),
      now: ctx.now,
    });
    ctx.entity('appointment', appointment.id);
    const [dto] = await toAppointmentDtos(ctx.tx, [appointment]);
    if (dto === undefined) throw new CommandError('not_found', 'appointment');
    return dto;
  },
});

export const appointmentCancel = defineCommand({
  name: 'appointment.cancel',
  summary:
    'Cancel an appointment. Its time is free again at once; the appointment stays in the calendar, crossed out.',
  input: z.strictObject({ appointmentId: z.uuid() }),
  output: appointmentDto,
  permission: 'booking:edit',
  effect: 'write',
  async handler(ctx, { appointmentId }) {
    const cancelled = await queries.booking.cancelAppointment(
      ctx.tx,
      appointmentId,
      ctx.actor.kind,
      ctx.now,
    );
    if (cancelled === undefined) throw new CommandError('conflict', 'not_confirmed');
    ctx.entity('appointment', cancelled.id);
    if (cancelled.source === 'booking') {
      await ctx.emit('booking/cancelled', { studioId: ctx.studioId, appointmentId: cancelled.id });
    }
    const [dto] = await toAppointmentDtos(ctx.tx, [cancelled]);
    if (dto === undefined) throw new CommandError('not_found', 'appointment');
    return dto;
  },
});
