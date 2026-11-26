/**
 * Everything that makes a time taken, and the rules of a booking type, read
 * for the free-time function (ADR 0047). One place, used by the booking page,
 * by the server's check of a booking, and by moving a booking.
 */
import { queries, type StudioTx } from '@studio/db';
import { slugify } from '../../studios/domain/slug.ts';
import type { BookingRules, Busy, WeeklyHours } from '../domain/slots.ts';

export interface Bookable {
  type: queries.booking.BookingType;
  /** How the type is named in the site's addresses: from its name, never its id (ADR 0029). */
  key: string;
}

/** The types the site offers, each with the key its address uses. */
export async function bookableTypes(tx: StudioTx): Promise<Bookable[]> {
  const seen = new Map<string, number>();
  return (await queries.booking.listBookingTypes(tx))
    .filter((type) => type.bookable)
    .map((type) => {
      const base = slugify(type.name) || 'session';
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      return { type, key: count === 1 ? base : `${base}-${String(count)}` };
    });
}

export const rulesOf = (type: queries.booking.BookingType): BookingRules => ({
  durationMinutes: type.durationMinutes,
  bufferBeforeMinutes: type.bufferBeforeMinutes,
  bufferAfterMinutes: type.bufferAfterMinutes,
  noticeMinutes: type.noticeMinutes,
  horizonDays: type.horizonDays,
  dailyCap: type.dailyCap,
  stepMinutes: type.stepMinutes,
});

export async function weeklyHours(tx: StudioTx): Promise<WeeklyHours[]> {
  return (await queries.booking.listOpeningHours(tx)).map(
    ({ weekday, startMinute, endMinute }) => ({
      weekday,
      startMinute,
      endMinute,
    }),
  );
}

/**
 * What is taken between two moments: appointments that are not cancelled and
 * blocked times. `except` leaves one appointment out, for moving it.
 */
export async function busyBetween(
  tx: StudioTx,
  from: Date,
  to: Date,
  except?: string,
): Promise<Busy[]> {
  const appointments = (await queries.booking.appointmentsBetween(tx, from, to))
    .filter((appointment) => appointment.id !== except)
    .map((appointment) => ({
      start: appointment.startsAt,
      end: appointment.endsAt,
      bookingTypeId: appointment.bookingTypeId,
    }));
  const blocked = (await queries.booking.blockedBetween(tx, from, to)).map((block) => ({
    start: block.startsAt,
    end: block.endsAt,
  }));
  const calendar = await queries.booking.calendarBusyBetween(tx, from, to);
  return [...appointments, ...blocked, ...calendar];
}

/** How old busy times read from Google may be before the booking page stops offering times. */
const FRESH_MS = 60 * 60 * 1_000;

/**
 * Whether the studio's busy times can be trusted (ADR 0048): yes without a Google calendar;
 * with one, only if it was read within the hour and the last read did not fail. Otherwise the
 * booking page offers no times rather than times that may be taken.
 */
export async function busyTimesAreFresh(tx: StudioTx, now: Date): Promise<boolean> {
  const connection = await queries.booking.findCalendarConnection(tx);
  if (connection === undefined) return true;
  return (
    connection.status === 'connected' &&
    connection.lastReadAt !== null &&
    now.getTime() - connection.lastReadAt.getTime() <= FRESH_MS
  );
}
