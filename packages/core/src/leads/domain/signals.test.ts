import { describe, expect, it } from 'vitest';
import { readStamp, senderOf, signStamp } from './signals.ts';

const SECRET = 'a-test-secret-that-is-long-enough-for-hmac';
const drawn = new Date('2026-11-18T09:00:00.000Z');
const later = (ms: number): Date => new Date(drawn.getTime() + ms);

describe('the stamp a form carries', () => {
  it('says how long ago the form was drawn', () => {
    const stamp = signStamp(SECRET, drawn);
    expect(readStamp(SECRET, stamp, later(4_200))).toBe(4_200);
  });

  it('is worth nothing when it is missing, malformed, made up or signed with another secret', () => {
    const stamp = signStamp(SECRET, drawn);
    const [, signature] = stamp.split('.');
    expect(readStamp(SECRET, null, drawn)).toBeNull();
    expect(readStamp(SECRET, '', drawn)).toBeNull();
    expect(readStamp(SECRET, 'yesterday', drawn)).toBeNull();
    // An older moment under the same signature: a bot trying to look patient.
    expect(
      readStamp(SECRET, `${String(drawn.getTime() - 60_000)}.${signature ?? ''}`, drawn),
    ).toBeNull();
    expect(readStamp('another-secret-that-is-long-enough-too', stamp, later(5_000))).toBeNull();
  });
});

describe('the sender of a request', () => {
  const from = (address: string): Headers =>
    new Headers({ 'x-forwarded-for': `${address}, 10.0.0.1` });

  it('is the same for one address on one day, and nothing like the address', () => {
    const one = senderOf(SECRET, from('203.0.113.7'), drawn);
    expect(one).toBe(senderOf(SECRET, from('203.0.113.7'), later(60_000)));
    expect(one).not.toBe(senderOf(SECRET, from('203.0.113.8'), drawn));
    expect(one).not.toContain('203');
    expect(one).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it('changes with the day, so no value lives longer than the count it keeps', () => {
    const today = senderOf(SECRET, from('203.0.113.7'), drawn);
    expect(senderOf(SECRET, from('203.0.113.7'), later(24 * 60 * 60 * 1000))).not.toBe(today);
  });

  it('is unknown when the request does not say where it came from', () => {
    expect(senderOf(SECRET, new Headers(), drawn)).toBeUndefined();
    expect(senderOf(SECRET, new Headers({ 'x-real-ip': '203.0.113.7' }), drawn)).toBeDefined();
  });
});
