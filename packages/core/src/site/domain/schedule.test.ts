import { describe, expect, it } from 'vitest';
import { instantIn, localTimeOf, scheduledMoment } from './schedule.ts';

const VIENNA = 'Europe/Vienna';
const LONDON = 'Europe/London';

describe('a time on the studio’s clock', () => {
  it('is one moment, in winter and in summer', () => {
    expect(instantIn('2026-11-20T09:00', VIENNA)?.toISOString()).toBe('2026-11-20T08:00:00.000Z');
    expect(instantIn('2026-07-01T09:00', VIENNA)?.toISOString()).toBe('2026-07-01T07:00:00.000Z');
    expect(instantIn('2026-07-01T09:00', LONDON)?.toISOString()).toBe('2026-07-01T08:00:00.000Z');
    expect(instantIn('2026-11-20T09:00:30', VIENNA)?.toISOString()).toBe(
      '2026-11-20T08:00:30.000Z',
    );
  });

  it('the night the clocks go forward: an hour that does not exist is read after the jump', () => {
    // In Vienna 02:00 became 03:00 on 29 March 2026.
    const at = instantIn('2026-03-29T02:30', VIENNA);
    expect(at?.toISOString()).toBe('2026-03-29T01:30:00.000Z');
    expect(localTimeOf(at ?? new Date(0), VIENNA)).toBe('2026-03-29T03:30');
  });

  it('the night the clocks go back: an hour that happens twice means its first time', () => {
    // In Vienna 03:00 became 02:00 again on 25 October 2026.
    expect(instantIn('2026-10-25T02:30', VIENNA)?.toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('reads back as the same wall time', () => {
    for (const local of ['2026-11-20T09:00', '2026-07-01T23:45', '2027-01-01T00:00']) {
      expect(localTimeOf(instantIn(local, VIENNA) ?? new Date(0), VIENNA)).toBe(local);
    }
  });

  it('is nothing for text that is no day and time', () => {
    for (const text of [
      '',
      'tomorrow',
      '2026-02-30T09:00',
      '2026-11-20T24:00',
      '2026-11-20 09:00',
    ]) {
      expect(instantIn(text, VIENNA), text).toBeUndefined();
    }
  });
});

describe('a publication may be scheduled', () => {
  const now = new Date('2026-11-17T12:00:00Z');

  it('for a moment still to come, up to a year ahead', () => {
    expect(scheduledMoment('2026-11-17T13:01', VIENNA, now)).toEqual({
      ok: true,
      at: new Date('2026-11-17T12:01:00Z'),
    });
    expect(scheduledMoment('2027-11-17T12:00', VIENNA, now)).toMatchObject({ ok: true });
  });

  it('not for a moment that has passed, nor more than a year ahead, nor for no time at all', () => {
    expect(scheduledMoment('2026-11-17T13:00', VIENNA, now)).toEqual({
      ok: false,
      problem: 'in_the_past',
    });
    expect(scheduledMoment('2027-11-20T09:00', VIENNA, now)).toEqual({
      ok: false,
      problem: 'too_far_ahead',
    });
    expect(scheduledMoment('soon', VIENNA, now)).toEqual({ ok: false, problem: 'not_a_time' });
  });
});
