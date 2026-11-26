/**
 * When a scheduled publication happens. A person types a day and a time on the
 * studio's own clock ("Friday, 09:00" in Vienna); this turns that into one
 * exact moment, and back. Pure code: no clock of its own.
 */

/** A day and a time on a wall clock: `2026-11-20T09:00`, seconds optional. */
export const LOCAL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** How far ahead a publication may be scheduled. */
export const MAX_SCHEDULE_DAYS = 366;

/** What the wall clock in `timeZone` shows at `instant`, as if that were UTC: for working out offsets. */
function wallClockAsUtc(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type: string): number => Number(parts.find((entry) => entry.type === type)?.value);
  return Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
}

/**
 * The moment at which the wall clock in `timeZone` shows `local`, or
 * `undefined` for text that is no day and time.
 *
 * On the night the clocks go forward an hour does not exist: 02:30 is read as
 * the moment after the jump (03:30). On the night they go back an hour happens
 * twice: the first of the two is meant.
 */
export function instantIn(local: string, timeZone: string): Date | undefined {
  const match = LOCAL_TIME.exec(local);
  if (match === null) return undefined;
  const [year, month, day, hour, minute, second] = match
    .slice(1)
    // The seconds may be missing: a group that did not match is undefined.
    .map((value: string | undefined) => Number(value ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  // The day must exist as written: no 31 February.
  const check = new Date(asUtc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return undefined;
  }
  // The earlier of the two offsets around that wall time, so a repeated hour means its first time.
  const offsets = [asUtc - 3 * 3_600_000, asUtc + 3 * 3_600_000].map(
    (probe) => wallClockAsUtc(probe, timeZone) - probe,
  );
  const candidates = offsets
    .map((offset) => asUtc - offset)
    .filter((instant) => wallClockAsUtc(instant, timeZone) === asUtc)
    .sort((first, second) => first - second);
  const [first] = candidates;
  if (first !== undefined) return new Date(first);
  // An hour that does not exist. Read with the offset from before the jump, 02:30 is the
  // moment the clock shows 03:30: as far past the jump as the person meant.
  return new Date(asUtc - (offsets[0] ?? 0));
}

/** What the wall clock in `timeZone` shows at `instant`: `2026-11-20T09:00`. */
export function localTimeOf(instant: Date, timeZone: string): string {
  return new Date(wallClockAsUtc(instant.getTime(), timeZone)).toISOString().slice(0, 16);
}

export type ScheduleProblem = 'not_a_time' | 'in_the_past' | 'too_far_ahead';

/** Whether a publication may be scheduled for `local` on the studio's clock, at `now`. */
export function scheduledMoment(
  local: string,
  timeZone: string,
  now: Date,
): { ok: true; at: Date } | { ok: false; problem: ScheduleProblem } {
  const at = instantIn(local, timeZone);
  if (at === undefined) return { ok: false, problem: 'not_a_time' };
  if (at.getTime() <= now.getTime()) return { ok: false, problem: 'in_the_past' };
  if (at.getTime() > now.getTime() + MAX_SCHEDULE_DAYS * 86_400_000) {
    return { ok: false, problem: 'too_far_ahead' };
  }
  return { ok: true, at };
}
