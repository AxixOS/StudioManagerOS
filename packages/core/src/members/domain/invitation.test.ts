import { describe, expect, it } from 'vitest';
import { emailSchema, invitationExpiry, invitationState } from './invitation.ts';

const now = new Date('2026-11-13T12:00:00Z');

describe('invitations', () => {
  it('last seven days', () => {
    expect(invitationExpiry(now).toISOString()).toBe('2026-11-20T12:00:00.000Z');
  });

  it('are open until the moment they expire, and a decision outlives the expiry', () => {
    const at = (iso: string) => new Date(iso);
    const pending = { status: 'pending' as const, expiresAt: at('2026-11-20T12:00:00Z') };
    expect(invitationState(pending, at('2026-11-20T11:59:59Z'))).toBe('open');
    expect(invitationState(pending, at('2026-11-20T12:00:00Z'))).toBe('expired');
    expect(invitationState({ ...pending, status: 'accepted' }, at('2027-01-01T00:00:00Z'))).toBe(
      'accepted',
    );
    expect(invitationState({ ...pending, status: 'revoked' }, now)).toBe('revoked');
  });

  it('store addresses trimmed and in lower case', () => {
    expect(emailSchema.parse('  Kim@Atelier-Nord.Example ')).toBe('kim@atelier-nord.example');
    expect(emailSchema.safeParse('not an address').success).toBe(false);
  });
});
