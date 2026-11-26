import { and, asc, eq, gt, isNull, lt, ne, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  appointments,
  blockedTimes,
  bookingTypes,
  calendarBusy,
  calendarConnections,
  openingHours,
} from '../schema/index.ts';

export type BookingType = typeof bookingTypes.$inferSelect;
export type OpeningHours = typeof openingHours.$inferSelect;
export type BlockedTime = typeof blockedTimes.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;

/** What a person sets about a booking type. */
export interface BookingTypeFields {
  name: string;
  description: string | null;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  noticeMinutes: number;
  horizonDays: number;
  dailyCap: number | null;
  stepMinutes: number;
  location: string | null;
  amountMinor: number | null;
  currency: string | null;
  cancelUntilHours: number;
  bookable: boolean;
}

// ── Booking types ───────────────────────────────────────────────────────────

export async function listBookingTypes(tx: StudioTx): Promise<BookingType[]> {
  return tx
    .select()
    .from(bookingTypes)
    .where(isNull(bookingTypes.deletedAt))
    .orderBy(asc(bookingTypes.position), asc(bookingTypes.id));
}

export async function findBookingType(tx: StudioTx, id: string): Promise<BookingType | undefined> {
  const rows = await tx.select().from(bookingTypes).where(eq(bookingTypes.id, id));
  return rows[0];
}

export async function insertBookingType(
  tx: StudioTx,
  type: BookingTypeFields & { studioId: string; now: Date },
): Promise<BookingType> {
  const { now, ...values } = type;
  const rows = await tx
    .insert(bookingTypes)
    .values({
      ...values,
      position: sql<number>`(select coalesce(max(b.position), 0) + 1 from booking_types b where b.studio_id = ${type.studioId})`,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return rows[0] as BookingType;
}

export async function updateBookingType(
  tx: StudioTx,
  id: string,
  change: BookingTypeFields,
  now: Date,
): Promise<BookingType | undefined> {
  const rows = await tx
    .update(bookingTypes)
    .set({ ...change, updatedAt: now })
    .where(and(eq(bookingTypes.id, id), isNull(bookingTypes.deletedAt)))
    .returning();
  return rows[0];
}

export async function setBookingTypeRemoved(
  tx: StudioTx,
  id: string,
  removed: boolean,
  now: Date,
): Promise<BookingType | undefined> {
  const rows = await tx
    .update(bookingTypes)
    .set({ deletedAt: removed ? now : null, updatedAt: now })
    .where(eq(bookingTypes.id, id))
    .returning();
  return rows[0];
}

// ── Opening hours and blocked times ─────────────────────────────────────────

export async function listOpeningHours(tx: StudioTx): Promise<OpeningHours[]> {
  return tx
    .select()
    .from(openingHours)
    .orderBy(asc(openingHours.weekday), asc(openingHours.startMinute));
}

/** Replaces the studio's weekly hours with these windows. */
export async function replaceOpeningHours(
  tx: StudioTx,
  studioId: string,
  windows: readonly { weekday: number; startMinute: number; endMinute: number }[],
): Promise<OpeningHours[]> {
  await tx.delete(openingHours);
  if (windows.length === 0) return [];
  return tx
    .insert(openingHours)
    .values(windows.map((window) => ({ ...window, studioId })))
    .returning();
}

/** Blocked times that touch the stretch from `from` to `to`. */
export async function blockedBetween(tx: StudioTx, from: Date, to: Date): Promise<BlockedTime[]> {
  return tx
    .select()
    .from(blockedTimes)
    .where(and(lt(blockedTimes.startsAt, to), gt(blockedTimes.endsAt, from)))
    .orderBy(asc(blockedTimes.startsAt));
}

export async function insertBlockedTime(
  tx: StudioTx,
  block: { studioId: string; startsAt: Date; endsAt: Date; note: string | null; now: Date },
): Promise<BlockedTime> {
  const { now, ...values } = block;
  const rows = await tx
    .insert(blockedTimes)
    .values({ ...values, createdAt: now })
    .returning();
  return rows[0] as BlockedTime;
}

export async function deleteBlockedTime(
  tx: StudioTx,
  id: string,
): Promise<BlockedTime | undefined> {
  const rows = await tx.delete(blockedTimes).where(eq(blockedTimes.id, id)).returning();
  return rows[0];
}

// ── Sessions ────────────────────────────────────────────────────────────────

/**
 * Holds the studio's appointments still while a booking is checked and written, so
 * two people pressing for one time at once get one booking (ADR 0047).
 */
export async function lockAppointments(tx: StudioTx, studioId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`appointments:${studioId}`}))`);
}

/** Sessions that are not cancelled and touch the stretch from `from` to `to`. */
export async function appointmentsBetween(
  tx: StudioTx,
  from: Date,
  to: Date,
  options: { withCancelled?: boolean } = {},
): Promise<Appointment[]> {
  return tx
    .select()
    .from(appointments)
    .where(
      and(
        lt(appointments.startsAt, to),
        gt(appointments.endsAt, from),
        options.withCancelled === true ? undefined : ne(appointments.status, 'cancelled'),
      ),
    )
    .orderBy(asc(appointments.startsAt));
}

export async function findAppointment(tx: StudioTx, id: string): Promise<Appointment | undefined> {
  const rows = await tx.select().from(appointments).where(eq(appointments.id, id));
  return rows[0];
}

export async function findAppointmentByToken(
  tx: StudioTx,
  tokenHash: string,
): Promise<Appointment | undefined> {
  const rows = await tx
    .select()
    .from(appointments)
    .where(eq(appointments.manageTokenHash, tokenHash));
  return rows[0];
}

export async function insertAppointment(
  tx: StudioTx,
  session: {
    studioId: string;
    bookingTypeId: string | null;
    clientId: string | null;
    leadId: string | null;
    title: string;
    startsAt: Date;
    endsAt: Date;
    location: string | null;
    notes: string | null;
    source: 'booking' | 'manual';
    manageTokenHash: string | null;
    createdByType: string;
    createdById: string;
    now: Date;
  },
): Promise<Appointment> {
  const { now, ...values } = session;
  const rows = await tx
    .insert(appointments)
    .values({ ...values, createdAt: now, updatedAt: now })
    .returning();
  return rows[0] as Appointment;
}

export async function moveAppointment(
  tx: StudioTx,
  id: string,
  times: { startsAt: Date; endsAt: Date },
  now: Date,
): Promise<Appointment | undefined> {
  const rows = await tx
    .update(appointments)
    .set({ ...times, reminderSentAt: null, updatedAt: now })
    .where(and(eq(appointments.id, id), eq(appointments.status, 'confirmed')))
    .returning();
  return rows[0];
}

export async function cancelAppointment(
  tx: StudioTx,
  id: string,
  by: string,
  now: Date,
): Promise<Appointment | undefined> {
  const rows = await tx
    .update(appointments)
    .set({ status: 'cancelled', cancelledAt: now, cancelledByType: by, updatedAt: now })
    .where(and(eq(appointments.id, id), eq(appointments.status, 'confirmed')))
    .returning();
  return rows[0];
}

export async function markAppointmentMail(
  tx: StudioTx,
  id: string,
  mail: 'confirmation' | 'reminder',
  now: Date,
): Promise<void> {
  await tx
    .update(appointments)
    .set(mail === 'confirmation' ? { confirmationSentAt: now } : { reminderSentAt: now })
    .where(eq(appointments.id, id));
}

/** Gives a booking a new link: the hash of its token. An earlier link stops working. */
export async function setManageToken(
  tx: StudioTx,
  id: string,
  tokenHash: string,
  now: Date,
): Promise<void> {
  await tx
    .update(appointments)
    .set({ manageTokenHash: tokenHash, updatedAt: now })
    .where(eq(appointments.id, id));
}

// ── The studio's Google calendar (ADR 0048) ─────────────────────────────────

export type CalendarConnection = typeof calendarConnections.$inferSelect;

export async function findCalendarConnection(
  tx: StudioTx,
): Promise<CalendarConnection | undefined> {
  const rows = await tx.select().from(calendarConnections);
  return rows[0];
}

/** A new connection, in place of any earlier one: its busy times go with it. */
export async function saveCalendarConnection(
  tx: StudioTx,
  connection: {
    studioId: string;
    sealedCode: string;
    redirectUri: string;
    connectedBy: string;
    now: Date;
  },
): Promise<CalendarConnection> {
  await tx.delete(calendarBusy);
  await tx.delete(calendarConnections);
  const rows = await tx
    .insert(calendarConnections)
    .values({
      studioId: connection.studioId,
      status: 'connecting',
      sealedCode: connection.sealedCode,
      redirectUri: connection.redirectUri,
      connectedBy: connection.connectedBy,
      createdAt: connection.now,
      updatedAt: connection.now,
    })
    .returning();
  return rows[0] as CalendarConnection;
}

/** Forgets the connection and everything read through it. Whether there was one. */
export async function removeCalendarConnection(tx: StudioTx): Promise<boolean> {
  await tx.delete(calendarBusy);
  const rows = await tx.delete(calendarConnections).returning({ id: calendarConnections.id });
  return rows.length > 0;
}

export async function recordCalendarToken(
  tx: StudioTx,
  sealedToken: string,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(calendarConnections)
    .set({ sealedToken, sealedCode: null, updatedAt: now })
    .returning({ id: calendarConnections.id });
  return rows.length > 0;
}

/** Puts the busy times just read in place of the earlier ones, and says the calendar was read. */
export async function replaceCalendarBusy(
  tx: StudioTx,
  studioId: string,
  busy: readonly { start: string; end: string }[],
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(calendarConnections)
    .set({ status: 'connected', lastReadAt: now, failure: null, updatedAt: now })
    .returning({ id: calendarConnections.id });
  if (rows.length === 0) return false;
  await tx.delete(calendarBusy);
  if (busy.length > 0) {
    await tx.insert(calendarBusy).values(
      busy.map((entry) => ({
        studioId,
        startsAt: new Date(entry.start),
        endsAt: new Date(entry.end),
      })),
    );
  }
  return true;
}

export async function recordCalendarFailure(
  tx: StudioTx,
  failure: string,
  now: Date,
): Promise<void> {
  await tx.update(calendarConnections).set({ status: 'failing', failure, updatedAt: now });
}

export async function countCalendarBusy(tx: StudioTx, from: Date): Promise<number> {
  const rows = await tx
    .select({ id: calendarBusy.id })
    .from(calendarBusy)
    .where(gt(calendarBusy.endsAt, from));
  return rows.length;
}

export async function calendarBusyBetween(
  tx: StudioTx,
  from: Date,
  to: Date,
): Promise<{ start: Date; end: Date }[]> {
  const rows = await tx
    .select({ start: calendarBusy.startsAt, end: calendarBusy.endsAt })
    .from(calendarBusy)
    .where(and(lt(calendarBusy.startsAt, to), gt(calendarBusy.endsAt, from)));
  return rows;
}
