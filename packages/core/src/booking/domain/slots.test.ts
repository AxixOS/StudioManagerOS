import { describe, expect, it } from 'vitest';
import {
  daysBetween,
  freeSlots,
  isFree,
  weekdayOf,
  type BookingRules,
  type SlotQuery,
} from './slots.ts';

const VIENNA = 'Europe/Vienna';
const rules: BookingRules = {
  durationMinutes: 60,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  noticeMinutes: 24 * 60,
  horizonDays: 90,
  dailyCap: null,
  stepMinutes: 60,
};
// Monday to Friday, 09:00 to 17:00: the old system's defaults.
const weekdays = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 540, endMinute: 1020 }));
// Monday 16 Nov 2026, 08:00 in Vienna.
const monday = new Date('2026-11-16T07:00:00Z');

const query = (change: Partial<SlotQuery> = {}): SlotQuery => ({
  rules,
  bookingTypeId: 'type-a',
  hours: weekdays,
  timeZone: VIENNA,
  now: monday,
  busy: [],
  from: '2026-11-17',
  to: '2026-11-17',
  ...change,
});

const locals = (q: SlotQuery): string[] => freeSlots(q).map((slot) => slot.local.slice(11));

describe('free times', () => {
  it('fill the studio’s hours on its own clock, the last one ending at closing', () => {
    expect(locals(query())).toEqual([
      '09:00',
      '10:00',
      '11:00',
      '12:00',
      '13:00',
      '14:00',
      '15:00',
      '16:00',
    ]);
    const [first] = freeSlots(query());
    // 09:00 in Vienna in November is 08:00 UTC.
    expect(first?.start.toISOString()).toBe('2026-11-17T08:00:00.000Z');
    expect(first?.end.toISOString()).toBe('2026-11-17T09:00:00.000Z');
  });

  it('are none on a day the studio is closed', () => {
    expect(weekdayOf('2026-11-21')).toBe(6);
    expect(locals(query({ from: '2026-11-21', to: '2026-11-22' }))).toEqual([]);
  });

  it('keep the notice: nothing sooner than a day ahead, nothing beyond the horizon', () => {
    // Monday 08:00: Tuesday 08:00 is the earliest, so 09:00 Tuesday is the first; Monday has none.
    expect(locals(query({ from: '2026-11-16', to: '2026-11-16' }))).toEqual([]);
    expect(locals(query({ now: new Date('2026-11-16T09:30:00Z') }))[0]).toBe('11:00');
    const short = { ...rules, horizonDays: 2 };
    expect(
      freeSlots(query({ rules: short, from: '2026-11-17', to: '2026-11-25' })).at(-1)?.local,
    ).toBe('2026-11-17T16:00');
  });

  it('leave out what is busy, with the buffers around the session', () => {
    const busy = [
      { start: new Date('2026-11-17T10:00:00Z'), end: new Date('2026-11-17T11:00:00Z') },
    ];
    // 11:00 to 12:00 in Vienna is taken.
    expect(locals(query({ busy }))).toEqual([
      '09:00',
      '10:00',
      '12:00',
      '13:00',
      '14:00',
      '15:00',
      '16:00',
    ]);
    const buffered = { ...rules, bufferBeforeMinutes: 30, bufferAfterMinutes: 30 };
    // Half an hour on either side: 10:00 would end at 11:00 plus its buffer, 12:00 starts too soon after.
    expect(locals(query({ busy, rules: buffered }))).toEqual([
      '09:00',
      '13:00',
      '14:00',
      '15:00',
      '16:00',
    ]);
  });

  it('close a day once it holds as many of the type as it may', () => {
    const capped = { ...rules, dailyCap: 2 };
    const busy = [
      {
        start: new Date('2026-11-17T08:00:00Z'),
        end: new Date('2026-11-17T09:00:00Z'),
        bookingTypeId: 'type-a',
      },
      {
        start: new Date('2026-11-17T12:00:00Z'),
        end: new Date('2026-11-17T13:00:00Z'),
        bookingTypeId: 'type-a',
      },
    ];
    expect(locals(query({ rules: capped, busy }))).toEqual([]);
    // Sessions of another type do not count towards this type's cap.
    const other = busy.map((entry) => ({ ...entry, bookingTypeId: 'type-b' }));
    expect(locals(query({ rules: capped, busy: other }))).toHaveLength(6);
  });

  it('offer no time in the hour that does not exist when the clocks go forward', () => {
    // Sunday 28 March 2027: in Vienna 02:00 becomes 03:00.
    const night = [{ weekday: 7, startMinute: 60, endMinute: 240 }];
    const q = query({
      hours: night,
      rules: { ...rules, stepMinutes: 30 },
      now: new Date('2027-03-01T00:00:00Z'),
      from: '2027-03-28',
      to: '2027-03-28',
    });
    // 01:30 still exists; 02:00 and 02:30 do not.
    expect(locals(q)).toEqual(['01:00', '01:30', '03:00']);
  });

  it('offer the hour that happens twice when the clocks go back once', () => {
    // Sunday 25 October 2026: in Vienna 03:00 becomes 02:00 again.
    const night = [{ weekday: 7, startMinute: 120, endMinute: 240 }];
    const q = query({
      hours: night,
      now: new Date('2026-10-01T00:00:00Z'),
      from: '2026-10-25',
      to: '2026-10-25',
    });
    const slots = freeSlots(q);
    expect(slots.map((slot) => slot.local.slice(11))).toEqual(['02:00', '03:00']);
    // The first 02:00 is meant: still summer time, UTC+2.
    expect(slots[0]?.start.toISOString()).toBe('2026-10-25T00:00:00.000Z');
  });

  it('answers whether one exact time is free, as the server asks when somebody books', () => {
    const q = query();
    expect(isFree(q, new Date('2026-11-17T08:00:00Z'))).toBe(true);
    // Not on the step, outside the hours, or too soon.
    expect(isFree(q, new Date('2026-11-17T08:30:00Z'))).toBe(false);
    expect(isFree(q, new Date('2026-11-17T17:00:00Z'))).toBe(false);
    expect(isFree(q, new Date('2026-11-16T09:00:00Z'))).toBe(false);
  });

  it('counts days in the calendar, not in hours', () => {
    expect(daysBetween('2026-10-24', '2026-10-26')).toEqual([
      '2026-10-24',
      '2026-10-25',
      '2026-10-26',
    ]);
    expect(daysBetween('2026-11-02', '2026-11-01')).toEqual([]);
  });
});
