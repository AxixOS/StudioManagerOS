/**
 * The rules of the portal's sign-in (ADR 0053) that need no database: how a
 * link's token is made and kept, how long a link and a session last, and
 * where the portal's pages live on a studio's site.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';

/** A link someone asked for works this long. */
export const ASKED_LINK_MINUTES = 15;
/** A link in an email the studio sent (a gallery, a reminder) works this long: such mail is read days later. */
export const SENT_LINK_DAYS = 7;
/** A session lasts this long from its sign-in, and does not stretch. */
export const SESSION_DAYS = 30;
/** One address may ask for this many links in this many minutes, as for staff. */
export const ASK_LIMIT = { requests: 5, minutes: 15 } as const;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const askedLinkExpiry = (now: Date): Date =>
  new Date(now.getTime() + ASKED_LINK_MINUTES * MINUTE);
export const sentLinkExpiry = (now: Date): Date => new Date(now.getTime() + SENT_LINK_DAYS * DAY);
export const sessionExpiry = (now: Date): Date => new Date(now.getTime() + SESSION_DAYS * DAY);
export const askedSince = (now: Date): Date => new Date(now.getTime() - ASK_LIMIT.minutes * MINUTE);

/**
 * A link's token: made by the jobs app from the link's id with the app's
 * secret, so a retried email carries the same link. Only its hash is kept.
 */
export const portalTokenFor = (secret: string, linkId: string): string =>
  createHmac('sha256', secret).update(`portal-link:${linkId}`).digest('base64url');

export const hashPortalToken = (token: string): string =>
  createHash('sha256').update(`portal-link:${token}`).digest('base64url');

/** A new session's token, for the cookie. Random; only its hash is kept. */
export const newSessionToken = (): string => randomBytes(32).toString('base64url');

export const hashSessionToken = (token: string): string =>
  createHash('sha256').update(`portal-session:${token}`).digest('base64url');

/** What a token looks like, a link's or a session's; anything else opens nothing and is not looked up. */
export const PORTAL_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Where the portal lives on a studio's site. */
export const PORTAL_PREFIX = '/_portal';
/** The page a link leads to: one button that signs in. */
export const signInPath = (token: string): string => `${PORTAL_PREFIX}/in/${token}`;
export const galleryPath = (ref: string): string => `${PORTAL_PREFIX}/g/${ref}`;
export const photoPath = (ref: string, photo: string): string => `${galleryPath(ref)}/p/${photo}`;
/** A contract to read and sign, and questions to answer (ADR 0058). */
export const contractPath = (ref: string): string => `${PORTAL_PREFIX}/c/${ref}`;
export const questionnairePath = (ref: string): string => `${PORTAL_PREFIX}/q/${ref}`;
/** The name of the session cookie: with `__Host-` where the site is served over HTTPS. */
export const sessionCookieName = (secure: boolean): string => (secure ? '__Host-portal' : 'portal');

/** A portal address a link may land on: nothing outside the portal, nothing with a query. */
export const LANDING = /^\/_portal(\/[A-Za-z0-9/_-]*)?$/;

export type LinkState = 'open' | 'used' | 'expired';

/** Whether a link can still sign somebody in. */
export function linkState(link: { usedAt: Date | null; expiresAt: Date }, now: Date): LinkState {
  if (link.usedAt !== null) return 'used';
  if (link.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'open';
}
