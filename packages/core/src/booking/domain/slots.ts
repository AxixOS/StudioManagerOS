/**
 * Which times a booking type can be booked at (ADR 0047). One function, used
 * to draw the free times on the public site and to check a booking on the
 * server, so the two cannot disagree. Pure: the clock, the rules and what is
 * busy are handed in.
 *
 * Everything a person sets is on the studio's wall clock: "Monday 09:00 to
 * 17:00 in Vienna". Every instant is UTC. The night the clocks go forward has
 * an hour that does not exist, and no time is offered in it; the night they go
 * back has an hour twice, and its first time is meant.
 */
import { instantIn, localTimeOf } from '../../site/domain/schedule.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** What a booking type says about when it can be booked. */
export interface BookingRules {
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  /** How long before a time it must be booked at the latest. */
  noticeMinutes: number;
  /** How far ahead it can be booked. */
  horizonDays: number;
  /** How many of this type a day may hold; `null` for no limit. */
  dailyCap: number | null;
  /** Minutes between two times offered. */
  stepMinutes: number;
}

/** The studio's open hours on one weekday (1 Monday … 7 Sunday), in minutes after midnight. */
export interface WeeklyHours {
  weekday: number;
  startMinute: number;
  endMinute: number;
}

/** A stretch of time that is taken. `bookingTypeId` counts it towards that type's daily cap. */
export interface Busy {
  start: Date;
  end: Date;
  bookingTypeId?: string | null;
}

export interface SlotQuery {
  rules: BookingRules;
  bookingTypeId: string;
  hours: readonly WeeklyHours[];
  timeZone: string;
  now: Date;
  busy: readonly Busy[];
  /** The days to look at, on the studio's clock (`2026-11-20`). */
  from: string;
  to: string;
}

export interface Slot {
  start: Date;
  end: Date;
  /** The day and time on the studio's clock: `2026-11-20T09:00`. */
  local: string;
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** The days from `from` to `to`, both included, as calendar days. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  const first = Date.parse(`${from}T00:00:00Z`);
  const last = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(first) || Number.isNaN(last)) return days;
  for (let at = first; at <= last && days.length < 400; at += DAY) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days;
}

/** 1 for Monday … 7 for Sunday, for a calendar day. */
export const weekdayOf = (day: string): number => {
  const sunday0 = new Date(`${day}T00:00:00Z`).getUTCDay();
  return sunday0 === 0 ? 7 : sunday0;
};

/** The calendar day the studio's clock shows at an instant. */
export const dayOf = (instant: Date, timeZone: string): string =>
  localTimeOf(instant, timeZone).slice(0, 10);

const overlaps = (start: number, end: number, busy: Busy): boolean =>
  start < busy.end.getTime() && busy.start.getTime() < end;

/** Every free time of a booking type on the days asked, earliest first. */
export function freeSlots(query: SlotQuery): Slot[] {
  const { rules, hours, timeZone, now, busy } = query;
  const earliest = now.getTime() + rules.noticeMinutes * MINUTE;
  const latest = now.getTime() + rules.horizonDays * DAY;
  const length = rules.durationMinutes * MINUTE;
  const before = rules.bufferBeforeMinutes * MINUTE;
  const after = rules.bufferAfterMinutes * MINUTE;
  const step = Math.max(5, rules.stepMinutes);

  const slots: Slot[] = [];
  for (const day of daysBetween(query.from, query.to)) {
    // A day that holds as many of this type as it may is full.
    if (rules.dailyCap !== null) {
      const taken = busy.filter(
        (entry) =>
          entry.bookingTypeId === query.bookingTypeId && dayOf(entry.start, timeZone) === day,
      ).length;
      if (taken >= rules.dailyCap) continue;
    }
    const windows = hours.filter((window) => window.weekday === weekdayOf(day));
    for (const window of windows) {
      for (
        let minute = window.startMinute;
        minute + rules.durationMinutes <= window.endMinute;
        minute += step
      ) {
        const local = `${day}T${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
        const start = instantIn(local, timeZone);
        // A time the clocks jump over does not exist on that day.
        if (start === undefined || localTimeOf(start, timeZone).slice(0, 16) !== local) continue;
        const from = start.getTime();
        const to = from + length;
        if (from < earliest || from > latest) continue;
        if (busy.some((entry) => overlaps(from - before, to + after, entry))) continue;
        slots.push({ start, end: new Date(to), local });
      }
    }
  }
  return slots.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Whether one exact time is free: what the server asks again when somebody books. */
export function isFree(query: Omit<SlotQuery, 'from' | 'to'>, start: Date): boolean {
  const day = dayOf(start, query.timeZone);
  return freeSlots({ ...query, from: day, to: day }).some(
    (slot) => slot.start.getTime() === start.getTime(),
  );
}
