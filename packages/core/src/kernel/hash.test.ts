import { describe, expect, it } from 'vitest';
import { canonicalJson, proposalHash } from './hash.ts';
import { uuidv7 } from './ids.ts';

describe('proposalHash', () => {
  const studio = '0193a000-0000-7000-8000-00000000000a';

  it('does not depend on the order of keys', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}',
    );
    expect(proposalHash(studio, 'x.y', { email: 'a@b.example', role: 'staff' })).toBe(
      proposalHash(studio, 'x.y', { role: 'staff', email: 'a@b.example' }),
    );
  });

  it('changes when the input, the command or the studio changes', () => {
    const base = proposalHash(studio, 'member.invite', { email: 'a@b.example' });
    expect(proposalHash(studio, 'member.invite', { email: 'a@c.example' })).not.toBe(base);
    expect(proposalHash(studio, 'member.remove', { email: 'a@b.example' })).not.toBe(base);
    expect(
      proposalHash('0193b000-0000-7000-8000-00000000000b', 'member.invite', {
        email: 'a@b.example',
      }),
    ).not.toBe(base);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('uuidv7', () => {
  it('is a version 7 UUID that sorts by time', () => {
    const early = uuidv7(new Date('2026-01-01T00:00:00Z'));
    const late = uuidv7(new Date('2026-06-01T00:00:00Z'));
    for (const id of [early, late]) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(early < late).toBe(true);
    expect(uuidv7()).not.toBe(uuidv7());
  });
});
