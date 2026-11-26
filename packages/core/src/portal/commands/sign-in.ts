/**
 * Signing in to a studio's portal (ADR 0053), as a visitor of its site:
 *
 *   request-link  an address asks for a link; the same answer for every address
 *   open-link     the page a link leads to asks whether it can still sign in
 *   sign-in       its button: the link is used, and a session begins
 *   session       every portal request: which viewer the cookie names
 *   sign-out      the session ends
 *
 * A visitor leaves nothing in the audit log, so a sign-in writes its own entry
 * under the viewer it signed in (ADR 0006).
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, type Actor, type PortalActor } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { emailSchema } from '../../members/domain/invitation.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import {
  askedLinkExpiry,
  askedSince,
  ASK_LIMIT,
  hashPortalToken,
  hashSessionToken,
  linkState,
  newSessionToken,
  PORTAL_PREFIX,
  PORTAL_TOKEN,
  sessionExpiry,
} from '../domain/portal.ts';

const tokenSchema = z.string().regex(PORTAL_TOKEN);

/** The portal actor of a command open to the portal. Any other actor is refused. */
export function portalActorOf(actor: Actor): PortalActor {
  if (actor.kind !== 'client') throw new CommandError('forbidden', 'not_signed_in');
  return actor;
}

export const portalRequestLink = defineCommand({
  name: 'portal.request-link',
  summary: 'Ask for a link to sign in to the studio’s portal, by email.',
  input: z.strictObject({ email: emailSchema, locale: localeSchema }),
  // The same answer whether or not the address is known, or has asked too often.
  output: z.strictObject({ asked: z.literal(true) }),
  permission: 'clients:edit',
  effect: 'write',
  exposure: { siteForm: true },
  async handler(ctx, { email, locale }) {
    const key = emailKey(email);
    if (key === null) return { asked: true as const };
    let viewer = await queries.portal.findViewerByKey(ctx.tx, key);
    if (viewer === undefined) {
      const client = await queries.portal.clientWithAddress(ctx.tx, key);
      // An address the studio does not know gets no link, and no row.
      if (client === undefined) return { asked: true as const };
      viewer = await queries.portal.ensureViewer(ctx.tx, {
        studioId: ctx.studioId,
        email,
        emailKey: key,
        clientId: client.id,
      });
    }
    const asked = await queries.portal.countAskedLinks(ctx.tx, viewer.id, askedSince(ctx.now));
    if (asked >= ASK_LIMIT.requests) return { asked: true as const };
    const link = await queries.portal.insertLink(ctx.tx, {
      studioId: ctx.studioId,
      viewerId: viewer.id,
      kind: 'asked',
      landing: PORTAL_PREFIX,
      locale,
      expiresAt: askedLinkExpiry(ctx.now),
      createdAt: ctx.now,
    });
    await ctx.emit('portal/link.created', { studioId: ctx.studioId, linkId: link.id });
    return { asked: true as const };
  },
});

const linkStateSchema = z.enum(['open', 'used', 'expired', 'none']);

export const portalOpenLink = defineCommand({
  name: 'portal.open-link',
  summary: 'Say whether a portal link can still sign somebody in. Fetching a link opens nothing.',
  input: z.strictObject({ token: z.string().max(100) }),
  output: z.strictObject({ state: linkStateSchema }),
  permission: 'clients:read',
  effect: 'read',
  exposure: { site: true },
  async handler(ctx, { token }) {
    if (!PORTAL_TOKEN.test(token)) return { state: 'none' as const };
    const link = await queries.portal.findLinkByHash(ctx.tx, hashPortalToken(token));
    return { state: link === undefined ? ('none' as const) : linkState(link, ctx.now) };
  },
});

export const portalSignIn = defineCommand({
  name: 'portal.sign-in',
  summary: 'Use a portal link once, and begin a session in the portal.',
  input: z.strictObject({ token: z.string().max(100) }),
  output: z.discriminatedUnion('status', [
    z.strictObject({
      status: z.literal('signed-in'),
      /** For the cookie, once. Only its hash is kept. */
      sessionToken: tokenSchema,
      expiresAt: z.iso.datetime(),
      landing: z.string(),
    }),
    z.strictObject({ status: z.enum(['used', 'expired', 'none']) }),
  ]),
  permission: 'clients:edit',
  effect: 'write',
  exposure: { siteForm: true },
  // The audit log never holds a token.
  redact: () => ({}),
  async handler(ctx, { token }) {
    if (!PORTAL_TOKEN.test(token)) return { status: 'none' as const };
    const link = await queries.portal.lockLinkByHash(ctx.tx, hashPortalToken(token));
    if (link === undefined) return { status: 'none' as const };
    const state = linkState(link, ctx.now);
    if (state !== 'open') return { status: state };

    await queries.portal.markLinkUsed(ctx.tx, link.id, ctx.now);
    const sessionToken = newSessionToken();
    const expiresAt = sessionExpiry(ctx.now);
    const session = await queries.portal.insertSession(ctx.tx, {
      studioId: ctx.studioId,
      viewerId: link.viewerId,
      linkId: link.id,
      tokenHash: hashSessionToken(sessionToken),
      expiresAt,
    });
    // Sign-ins are audited (ADR 0006). A visitor leaves no entry, so the sign-in writes it,
    // under the viewer it signed in.
    await queries.audit.insertAuditEntry(ctx.tx, {
      studioId: ctx.studioId,
      actorType: 'client',
      actorId: link.viewerId,
      door: 'portal',
      action: 'portal.sign-in',
      entityType: 'portal-session',
      entityId: session.id,
      outcome: 'ok',
      detail: { via: link.kind },
    });
    return {
      status: 'signed-in' as const,
      sessionToken,
      expiresAt: expiresAt.toISOString(),
      landing: link.landing,
    };
  },
});

/**
 * Which viewer a session cookie names. The one read open to the site that
 * answers with ids (the catalogue test names it): its answer never leaves the
 * server, where the route builds the portal actor from it.
 */
export const portalSession = defineCommand({
  name: 'portal.session',
  summary: 'Find the live portal session a cookie names.',
  input: z.strictObject({ token: z.string().max(100) }),
  output: z
    .strictObject({ viewerId: z.uuid(), clientId: z.uuid().nullable(), email: z.string() })
    .nullable(),
  permission: 'clients:read',
  effect: 'read',
  exposure: { site: true },
  async handler(ctx, { token }) {
    if (!PORTAL_TOKEN.test(token)) return null;
    const session = await queries.portal.liveSession(ctx.tx, hashSessionToken(token), ctx.now);
    if (session === undefined) return null;
    const viewer = await queries.portal.findViewer(ctx.tx, session.viewerId);
    if (viewer === undefined) return null;
    return { viewerId: viewer.id, clientId: viewer.clientId, email: viewer.email };
  },
});

export const portalSignOut = defineCommand({
  name: 'portal.sign-out',
  summary: 'End the portal session a cookie names.',
  input: z.strictObject({ token: z.string().max(100) }),
  output: z.strictObject({ ended: z.boolean() }),
  permission: 'clients:edit',
  effect: 'write',
  exposure: { siteForm: true },
  redact: () => ({}),
  async handler(ctx, { token }) {
    if (!PORTAL_TOKEN.test(token)) return { ended: false };
    const session = await queries.portal.liveSession(ctx.tx, hashSessionToken(token), ctx.now);
    if (session === undefined) return { ended: false };
    await queries.portal.endSession(ctx.tx, session.id, ctx.now);
    return { ended: true };
  },
});
