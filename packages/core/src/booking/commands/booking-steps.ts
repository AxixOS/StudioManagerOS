/**
 * The steps every booking takes, wherever it comes from: the site's form
 * (ADR 0047), a customer's AI assistant asking for a time, and the studio
 * booking a time it was asked for (ADR 0057). One way to decide a time is
 * free, and one way to find the client.
 */
import { queries, type StudioTx } from '@studio/db';
import { emailKey, phoneKey } from '../../clients/domain/keys.ts';
import { splitName } from '../../clients/domain/csv.ts';
import { CommandError } from '../../kernel/index.ts';
import { isFree } from '../domain/slots.ts';
import { bookableTypes, busyBetween, busyTimesAreFresh, rulesOf, weeklyHours } from './busy.ts';

const DAY = 86_400_000;

type Bookable = Awaited<ReturnType<typeof bookableTypes>>[number];

/** The bookable type with this key, or a refusal. */
export async function bookableType(tx: StudioTx, key: string): Promise<Bookable> {
  const chosen = (await bookableTypes(tx)).find((entry) => entry.key === key);
  if (chosen === undefined) throw new CommandError('not_found', 'booking_type');
  return chosen;
}

/**
 * Whether `start` is free for `chosen` at this moment: asked on the server, with
 * the studio's appointments held still until the transaction ends (ADR 0047).
 * Answers the end of the booking, or refuses.
 */
export async function freeNow(
  tx: StudioTx,
  studioId: string,
  chosen: Bookable,
  start: Date,
  now: Date,
): Promise<Date> {
  const studio = await queries.studios.currentStudio(tx, studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  const end = new Date(start.getTime() + chosen.type.durationMinutes * 60_000);
  if (!(await busyTimesAreFresh(tx, now))) throw new CommandError('conflict', 'slot_unavailable');
  await queries.booking.lockAppointments(tx, studioId);
  const free = isFree(
    {
      rules: rulesOf(chosen.type),
      bookingTypeId: chosen.type.id,
      hours: await weeklyHours(tx),
      timeZone: studio.timeZone,
      now,
      busy: await busyBetween(tx, new Date(start.getTime() - DAY), new Date(end.getTime() + DAY)),
    },
    start,
  );
  if (!free) throw new CommandError('conflict', 'slot_unavailable');
  return end;
}

/** The client with this address, or a new one: a booker becomes a client. */
export async function clientFor(
  tx: StudioTx,
  person: {
    studioId: string;
    name: string;
    email: string;
    phone: string | null;
    createdByType: string;
    createdById: string;
    now: Date;
  },
) {
  const key = emailKey(person.email) ?? person.email.toLowerCase();
  return (
    (await queries.clients.findClientByEmailKey(tx, key)) ??
    (await queries.clients.insertClient(tx, {
      studioId: person.studioId,
      ...splitName(person.name),
      email: person.email,
      emailKey: key,
      phone: person.phone,
      phoneKey: phoneKey(person.phone),
      street: null,
      postcode: null,
      city: null,
      country: null,
      companyId: null,
      leadSourceId: null,
      notes: null,
      createdByType: person.createdByType,
      createdById: person.createdById,
      now: person.now,
    }))
  );
}
