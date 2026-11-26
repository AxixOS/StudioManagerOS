/**
 * What the jobs app needs to write about a booking (ADR 0047): the
 * confirmation to the client with the link to manage it, the email to the
 * studio's owners, the reminder the day before, and word of a cancellation.
 *
 * The link's token is made here, when the confirmation goes out, and only its
 * hash is kept: events carry ids only, and a stored token would open the
 * booking to anybody who could read the database.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { nameOf } from '../../clients/commands/dto.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { changeableUntil, newManageToken } from '../domain/manage.ts';

const letter = z.strictObject({
  appointmentId: z.uuid(),
  studioName: z.string(),
  studioHost: z.string().nullable(),
  studioSlug: z.string(),
  locale: localeSchema,
  timeZone: z.string(),
  typeName: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  location: z.string().nullable(),
  clientName: z.string(),
  clientEmail: z.email().nullable(),
  owners: z.array(z.email()),
  changeableUntil: z.iso.datetime(),
});

async function letterOf(tx: StudioTx, studioId: string, appointmentId: string) {
  const appointment = await queries.booking.findAppointment(tx, appointmentId);
  const studio = await queries.studios.currentStudio(tx, studioId);
  if (appointment === undefined || studio === undefined)
    throw new CommandError('not_found', 'appointment');
  const type =
    appointment.bookingTypeId === null
      ? undefined
      : await queries.booking.findBookingType(tx, appointment.bookingTypeId);
  const client =
    appointment.clientId === null
      ? undefined
      : await queries.clients.findClient(tx, appointment.clientId);
  const owners = (await queries.members.listMembers(tx))
    .filter((m) => m.role === 'owner')
    .map((m) => m.email);
  const host = await queries.site.findPrimaryHost(tx);
  return {
    appointment,
    letter: {
      appointmentId: appointment.id,
      studioName: studio.name,
      studioHost: host ?? null,
      studioSlug: studio.slug,
      locale: localeSchema.catch('en').parse(studio.defaultLocale),
      timeZone: studio.timeZone,
      typeName: type?.name ?? appointment.title,
      startsAt: appointment.startsAt.toISOString(),
      endsAt: appointment.endsAt.toISOString(),
      location: appointment.location,
      clientName: client === undefined ? '' : nameOf(client),
      clientEmail: client?.email ?? null,
      owners,
      changeableUntil: changeableUntil(
        appointment.startsAt,
        type?.cancelUntilHours ?? 0,
      ).toISOString(),
    },
  };
}

export const bookingConfirmationMail = defineCommand({
  name: 'booking.confirmation-mail',
  summary: 'Make the link a client manages a booking with, and load what its confirmation says.',
  input: z.strictObject({ appointmentId: z.uuid() }),
  output: z.strictObject({
    letter,
    /** The link's token, new each time: an earlier one that never reached the client stops working. */
    token: z.string(),
    /** `false` when there is nothing to send: cancelled, or confirmed already. */
    deliverable: z.boolean(),
  }),
  permission: 'booking:notify',
  effect: 'write',
  redact: (input) => input,
  async handler(ctx, { appointmentId }) {
    const { appointment, letter: loaded } = await letterOf(ctx.tx, ctx.studioId, appointmentId);
    const deliverable =
      appointment.status === 'confirmed' && appointment.confirmationSentAt === null;
    if (!deliverable) return { letter: loaded, token: '', deliverable };
    const { token, hash } = newManageToken();
    await queries.booking.setManageToken(ctx.tx, appointment.id, hash, ctx.now);
    ctx.entity('appointment', appointment.id);
    return { letter: loaded, token, deliverable };
  },
});

export const bookingLetter = defineCommand({
  name: 'booking.letter',
  summary:
    'Load what a reminder or a cancellation of a booking says, and whether it is still to be sent.',
  input: z.strictObject({
    appointmentId: z.uuid(),
    mail: z.enum(['reminder', 'cancelled', 'moved']),
  }),
  output: z.strictObject({ letter, deliverable: z.boolean() }),
  permission: 'booking:notify',
  effect: 'read',
  async handler(ctx, { appointmentId, mail }) {
    const { appointment, letter: loaded } = await letterOf(ctx.tx, ctx.studioId, appointmentId);
    const deliverable =
      mail === 'cancelled'
        ? appointment.status === 'cancelled'
        : appointment.status === 'confirmed' &&
          appointment.startsAt.getTime() > ctx.now.getTime() &&
          (mail === 'moved' || appointment.reminderSentAt === null);
    return { letter: loaded, deliverable };
  },
});

export const bookingMarkSent = defineCommand({
  name: 'booking.mark-sent',
  summary: 'Record that a booking’s confirmation or reminder went out.',
  input: z.strictObject({ appointmentId: z.uuid(), mail: z.enum(['confirmation', 'reminder']) }),
  output: z.strictObject({ marked: z.literal(true) }),
  permission: 'booking:notify',
  effect: 'write',
  async handler(ctx, { appointmentId, mail }) {
    await queries.booking.markAppointmentMail(ctx.tx, appointmentId, mail, ctx.now);
    ctx.entity('appointment', appointmentId);
    return { marked: true as const };
  },
});
