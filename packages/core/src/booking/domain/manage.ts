/**
 * A client manages their own booking by a link (ADR 0047). The link carries a
 * long random token; only its hash is stored, so a copy of the database opens
 * no booking. Until the booking type's limit before the session, the client
 * may cancel it or move it; after that the page says to contact the studio.
 */
import { createHash, randomBytes } from 'node:crypto';

/** A new token for a booking's link, and the hash that is stored. */
export function newManageToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashManageToken(token) };
}

export const hashManageToken = (token: string): string =>
  createHash('sha256').update(`booking-link:${token}`).digest('base64url');

/** What a token looks like; anything else opens nothing and is not even looked up. */
export const MANAGE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The last moment the client may still cancel or move a booking themselves. */
export const changeableUntil = (startsAt: Date, cancelUntilHours: number): Date =>
  new Date(startsAt.getTime() - cancelUntilHours * 3_600_000);

export const mayChangeItself = (startsAt: Date, cancelUntilHours: number, now: Date): boolean =>
  now.getTime() < changeableUntil(startsAt, cancelUntilHours).getTime();

/** When the reminder goes: a day before, or at once when the booking is closer than that. */
export const reminderAt = (startsAt: Date): Date => new Date(startsAt.getTime() - 24 * 3_600_000);
