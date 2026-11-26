/**
 * The client portal's sign-in (ADR 0053): who may sign in at a studio, the
 * links they were emailed, and the browsers they signed in with. Only hashes
 * of tokens are kept.
 */
import { and, asc, count, desc, eq, gt, isNull } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  clients,
  portalLinks,
  portalSessions,
  portalViewers,
  type PortalLinkKind,
} from '../schema/index.ts';

export type PortalViewer = typeof portalViewers.$inferSelect;
export type PortalLink = typeof portalLinks.$inferSelect;
export type PortalSession = typeof portalSessions.$inferSelect;

// ── Viewers ─────────────────────────────────────────────────────────────────

export async function findViewerByKey(
  tx: StudioTx,
  emailKey: string,
): Promise<PortalViewer | undefined> {
  const rows = await tx
    .select()
    .from(portalViewers)
    .where(eq(portalViewers.emailKey, emailKey))
    .limit(1);
  return rows[0];
}

export async function findViewer(tx: StudioTx, id: string): Promise<PortalViewer | undefined> {
  const rows = await tx.select().from(portalViewers).where(eq(portalViewers.id, id)).limit(1);
  return rows[0];
}

/**
 * The viewer with this address, made if there is none yet. Two requests at
 * the same moment find the same row.
 */
export async function ensureViewer(
  tx: StudioTx,
  viewer: { studioId: string; email: string; emailKey: string; clientId: string | null },
): Promise<PortalViewer> {
  await tx
    .insert(portalViewers)
    .values(viewer)
    .onConflictDoNothing({
      target: [portalViewers.studioId, portalViewers.emailKey],
    });
  const found = await findViewerByKey(tx, viewer.emailKey);
  if (found === undefined) throw new Error('A viewer that was just made must be found.');
  if (found.clientId === null && viewer.clientId !== null) {
    const rows = await tx
      .update(portalViewers)
      .set({ clientId: viewer.clientId })
      .where(eq(portalViewers.id, found.id))
      .returning();
    return rows[0] as PortalViewer;
  }
  return found;
}

/**
 * The client a viewer's address belongs to: the oldest client of the studio
 * with that address who was not removed or merged into another.
 */
export async function clientWithAddress(
  tx: StudioTx,
  emailKey: string,
): Promise<{ id: string; firstName: string; lastName: string } | undefined> {
  const rows = await tx
    .select({ id: clients.id, firstName: clients.firstName, lastName: clients.lastName })
    .from(clients)
    .where(
      and(eq(clients.emailKey, emailKey), isNull(clients.deletedAt), isNull(clients.mergedIntoId)),
    )
    .orderBy(asc(clients.createdAt))
    .limit(1);
  return rows[0];
}

// ── Links ───────────────────────────────────────────────────────────────────

export async function insertLink(
  tx: StudioTx,
  link: {
    studioId: string;
    viewerId: string;
    kind: PortalLinkKind;
    landing: string;
    locale: string;
    expiresAt: Date;
    /** The command's clock, which the limit on asking counts by. */
    createdAt: Date;
  },
): Promise<PortalLink> {
  const rows = await tx.insert(portalLinks).values(link).returning();
  return rows[0] as PortalLink;
}

export async function findLink(tx: StudioTx, id: string): Promise<PortalLink | undefined> {
  const rows = await tx.select().from(portalLinks).where(eq(portalLinks.id, id)).limit(1);
  return rows[0];
}

/** How many links a viewer asked for since a moment: the limit on asking. */
export async function countAskedLinks(
  tx: StudioTx,
  viewerId: string,
  since: Date,
): Promise<number> {
  const rows = await tx
    .select({ n: count() })
    .from(portalLinks)
    .where(
      and(
        eq(portalLinks.viewerId, viewerId),
        eq(portalLinks.kind, 'asked'),
        gt(portalLinks.createdAt, since),
      ),
    );
  return rows[0]?.n ?? 0;
}

/** Keeps a link's hash as its email leaves. Once only: a retry finds it kept and changes nothing. */
export async function keepLinkToken(
  tx: StudioTx,
  id: string,
  tokenHash: string,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(portalLinks)
    .set({ tokenHash, sentAt: now })
    .where(and(eq(portalLinks.id, id), isNull(portalLinks.tokenHash)))
    .returning({ id: portalLinks.id });
  return rows.length === 1;
}

/** The link a token's hash opens, locked so it can be used once only. */
export async function lockLinkByHash(
  tx: StudioTx,
  tokenHash: string,
): Promise<PortalLink | undefined> {
  const rows = await tx
    .select()
    .from(portalLinks)
    .where(eq(portalLinks.tokenHash, tokenHash))
    .limit(1)
    .for('update');
  return rows[0];
}

export async function findLinkByHash(
  tx: StudioTx,
  tokenHash: string,
): Promise<PortalLink | undefined> {
  const rows = await tx
    .select()
    .from(portalLinks)
    .where(eq(portalLinks.tokenHash, tokenHash))
    .limit(1);
  return rows[0];
}

/** The studio's links in the order they were written, newest first (ids are UUIDv7): never a token. */
export async function newestLinks(tx: StudioTx, limit: number): Promise<PortalLink[]> {
  return tx.select().from(portalLinks).orderBy(desc(portalLinks.id)).limit(limit);
}

export async function markLinkUsed(tx: StudioTx, id: string, now: Date): Promise<void> {
  await tx.update(portalLinks).set({ usedAt: now }).where(eq(portalLinks.id, id));
}

// ── Sessions ────────────────────────────────────────────────────────────────

export async function insertSession(
  tx: StudioTx,
  session: {
    studioId: string;
    viewerId: string;
    linkId: string;
    tokenHash: string;
    expiresAt: Date;
  },
): Promise<PortalSession> {
  const rows = await tx.insert(portalSessions).values(session).returning();
  return rows[0] as PortalSession;
}

/** The session a cookie's hash names, if it has not ended or run out. */
export async function liveSession(
  tx: StudioTx,
  tokenHash: string,
  now: Date,
): Promise<PortalSession | undefined> {
  const rows = await tx
    .select()
    .from(portalSessions)
    .where(
      and(
        eq(portalSessions.tokenHash, tokenHash),
        isNull(portalSessions.endedAt),
        gt(portalSessions.expiresAt, now),
      ),
    )
    .limit(1);
  return rows[0];
}

export async function endSession(tx: StudioTx, id: string, now: Date): Promise<void> {
  await tx
    .update(portalSessions)
    .set({ endedAt: now })
    .where(and(eq(portalSessions.id, id), isNull(portalSessions.endedAt)));
}

/** A viewer's sessions, newest first: for the admin and for the tests. */
export async function sessionsOf(tx: StudioTx, viewerId: string): Promise<PortalSession[]> {
  return tx
    .select()
    .from(portalSessions)
    .where(eq(portalSessions.viewerId, viewerId))
    .orderBy(desc(portalSessions.createdAt));
}

export * from './portal-records.ts';
