import { describe, expect, it } from 'vitest';
import { readState, seal, signState, unseal } from './seal.ts';

const SECRET = 'a-test-secret-that-is-long-enough-for-hmac';

describe('sealing what a calendar connection holds', () => {
  it('opens again with the same secret, and differs every time', () => {
    const one = seal(SECRET, 'refresh-token');
    expect(unseal(SECRET, one)).toBe('refresh-token');
    expect(seal(SECRET, 'refresh-token')).not.toBe(one);
    expect(one).not.toContain('refresh-token');
  });

  it('opens nothing with another secret, or when anything was changed', () => {
    const sealed = seal(SECRET, 'refresh-token');
    expect(unseal('another-secret-that-is-long-enough-too', sealed)).toBeUndefined();
    const [version, iv, tag, body = ''] = sealed.split('.');
    // The character before the last is swapped for another one, never for itself.
    const swapped = body.at(-2) === 'A' ? 'B' : 'A';
    const changed = `${body.slice(0, -2)}${swapped}${body.slice(-1)}`;
    expect(unseal(SECRET, [version, iv, tag, changed].join('.'))).toBeUndefined();
    expect(unseal(SECRET, 'not sealed')).toBeUndefined();
  });

  it('keeps each purpose apart: a return address is not a calendar code', () => {
    const sealed = seal(SECRET, 'https://site.example/_invoice/x', 'checkout-return');
    expect(unseal(SECRET, sealed, 'checkout-return')).toBe('https://site.example/_invoice/x');
    expect(unseal(SECRET, sealed)).toBeUndefined();
  });
});

describe('the state of a connection', () => {
  const now = new Date('2026-11-18T10:00:00Z');
  const state = { studioId: 'studio', userId: 'person', until: now.getTime() + 600_000 };

  it('names the studio and the person while it lasts', () => {
    expect(readState(SECRET, signState(SECRET, state), now)).toEqual({
      studioId: 'studio',
      userId: 'person',
    });
    expect(
      readState(SECRET, signState(SECRET, state), new Date(now.getTime() + 600_001)),
    ).toBeUndefined();
  });

  it('is worth nothing when made up or changed', () => {
    const signed = signState(SECRET, state);
    const [body = ''] = signed.split('.');
    const other = Buffer.from(JSON.stringify({ ...state, studioId: 'another' })).toString(
      'base64url',
    );
    expect(readState(SECRET, signed.replace(body, other), now)).toBeUndefined();
    expect(readState(SECRET, 'studio', now)).toBeUndefined();
    expect(readState(SECRET, null, now)).toBeUndefined();
  });
});
