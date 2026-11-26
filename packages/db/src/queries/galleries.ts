/**
 * Galleries (ADR 0054): a client's photographs, who may look at them, what
 * each viewer picked, and the ZIPs built of them.
 */
import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  assets,
  clients,
  galleries,
  galleryPhotos,
  galleryPicks,
  galleryViewers,
  portalViewers,
} from '../schema/index.ts';
import { qualified } from './qualified.ts';

export type Gallery = typeof galleries.$inferSelect;
export type GalleryViewer = typeof galleryViewers.$inferSelect;

// ── Galleries ───────────────────────────────────────────────────────────────

export async function insertGallery(
  tx: StudioTx,
  gallery: typeof galleries.$inferInsert,
): Promise<Gallery> {
  const rows = await tx.insert(galleries).values(gallery).returning();
  return rows[0] as Gallery;
}

export async function findGallery(tx: StudioTx, id: string): Promise<Gallery | undefined> {
  const rows = await tx.select().from(galleries).where(eq(galleries.id, id)).limit(1);
  return rows[0];
}

export async function findGalleryByRef(tx: StudioTx, ref: string): Promise<Gallery | undefined> {
  const rows = await tx.select().from(galleries).where(eq(galleries.ref, ref)).limit(1);
  return rows[0];
}

/** The same gallery, locked: for a send, a submit or a change of its settings. */
export async function lockGallery(tx: StudioTx, id: string): Promise<Gallery | undefined> {
  const rows = await tx.select().from(galleries).where(eq(galleries.id, id)).limit(1).for('update');
  return rows[0];
}

export async function updateGallery(
  tx: StudioTx,
  id: string,
  change: Partial<
    Pick<
      Gallery,
      | 'title'
      | 'watermark'
      | 'downloads'
      | 'selecting'
      | 'selectionMax'
      | 'openUntil'
      | 'sentAt'
      | 'sendApprovalId'
      | 'remindedAt'
      | 'deletedAt'
    >
  >,
  now: Date,
): Promise<Gallery> {
  const rows = await tx
    .update(galleries)
    .set({ ...change, updatedAt: now })
    .where(eq(galleries.id, id))
    .returning();
  return rows[0] as Gallery;
}

export interface GalleryRow extends Gallery {
  clientName: string;
  photoCount: number;
  viewerCount: number;
  submittedCount: number;
}

/** The studio's galleries, newest first, with their client and a few counts. */
export async function listGalleries(
  tx: StudioTx,
  options: { removed: boolean },
): Promise<GalleryRow[]> {
  const rows = await tx
    .select({
      gallery: galleries,
      firstName: clients.firstName,
      lastName: clients.lastName,
      photoCount: sql<number>`(select count(*)::int from ${galleryPhotos} gp join ${assets} a
        on a.studio_id = gp.studio_id and a.id = gp.asset_id
        where gp.gallery_id = ${qualified(galleries.id)} and a.deleted_at is null)`,
      viewerCount: sql<number>`(select count(*)::int from ${galleryViewers} gv
        where gv.gallery_id = ${qualified(galleries.id)} and gv.removed_at is null)`,
      submittedCount: sql<number>`(select count(*)::int from ${galleryViewers} gv
        where gv.gallery_id = ${qualified(galleries.id)} and gv.removed_at is null
        and gv.submitted_at is not null)`,
    })
    .from(galleries)
    .innerJoin(
      clients,
      and(eq(clients.studioId, galleries.studioId), eq(clients.id, galleries.clientId)),
    )
    .where(options.removed ? isNotNull(galleries.deletedAt) : isNull(galleries.deletedAt))
    .orderBy(desc(galleries.createdAt));
  return rows.map((row) => ({
    ...row.gallery,
    clientName: `${row.firstName} ${row.lastName}`.trim(),
    photoCount: row.photoCount,
    viewerCount: row.viewerCount,
    submittedCount: row.submittedCount,
  }));
}

/** Sent galleries that close between two moments and were not reminded: for the daily sweep. */
export async function galleriesToRemind(
  tx: StudioTx,
  now: Date,
  closesBefore: Date,
): Promise<Gallery[]> {
  return tx
    .select()
    .from(galleries)
    .where(
      and(
        isNotNull(galleries.sentAt),
        isNull(galleries.remindedAt),
        isNull(galleries.deletedAt),
        gt(galleries.openUntil, now),
        lte(galleries.openUntil, closesBefore),
      ),
    );
}

// ── Photographs ─────────────────────────────────────────────────────────────

export async function addPhoto(
  tx: StudioTx,
  photo: { studioId: string; galleryId: string; assetId: string },
): Promise<{ id: string; position: number }> {
  const next = await tx
    .select({ n: sql<number>`coalesce(max(${galleryPhotos.position}) + 1, 0)::int` })
    .from(galleryPhotos)
    .where(eq(galleryPhotos.galleryId, photo.galleryId));
  const rows = await tx
    .insert(galleryPhotos)
    .values({ ...photo, position: next[0]?.n ?? 0 })
    .returning({ id: galleryPhotos.id, position: galleryPhotos.position });
  return rows[0] as { id: string; position: number };
}

export interface GalleryPhotoRow {
  id: string;
  position: number;
  assetId: string;
  publicId: string;
  status: string;
  fileName: string;
  width: number | null;
  height: number | null;
  blur: string | null;
  variants: unknown;
  pipelineVersion: number | null;
  failure: string | null;
  deletedAt: Date | null;
}

/** A gallery's photographs in their order. Removed ones only when asked for. */
export async function photosOf(
  tx: StudioTx,
  galleryId: string,
  options: { removed: boolean } = { removed: false },
): Promise<GalleryPhotoRow[]> {
  return tx
    .select({
      id: galleryPhotos.id,
      position: galleryPhotos.position,
      assetId: assets.id,
      publicId: assets.publicId,
      status: assets.status,
      fileName: assets.fileName,
      width: assets.width,
      height: assets.height,
      blur: assets.blur,
      variants: assets.variants,
      pipelineVersion: assets.pipelineVersion,
      failure: assets.failure,
      deletedAt: assets.deletedAt,
    })
    .from(galleryPhotos)
    .innerJoin(
      assets,
      and(eq(assets.studioId, galleryPhotos.studioId), eq(assets.id, galleryPhotos.assetId)),
    )
    .where(
      and(
        eq(galleryPhotos.galleryId, galleryId),
        options.removed ? isNotNull(assets.deletedAt) : isNull(assets.deletedAt),
      ),
    )
    .orderBy(asc(galleryPhotos.position), asc(galleryPhotos.createdAt));
}

/** The gallery a file belongs to, if it is a gallery's photograph. */
export async function galleryOfAsset(
  tx: StudioTx,
  assetId: string,
): Promise<{ galleryId: string; photoId: string } | undefined> {
  const rows = await tx
    .select({ galleryId: galleryPhotos.galleryId, photoId: galleryPhotos.id })
    .from(galleryPhotos)
    .where(eq(galleryPhotos.assetId, assetId))
    .limit(1);
  return rows[0];
}

// ── Viewers ─────────────────────────────────────────────────────────────────

/** Adds a viewer, or brings back one who was taken away. */
export async function addViewer(
  tx: StudioTx,
  viewer: { studioId: string; galleryId: string; viewerId: string; addedBy: 'studio' | 'client' },
): Promise<GalleryViewer> {
  await tx
    .insert(galleryViewers)
    .values(viewer)
    .onConflictDoNothing({
      target: [galleryViewers.studioId, galleryViewers.galleryId, galleryViewers.viewerId],
    });
  const rows = await tx
    .update(galleryViewers)
    .set({ removedAt: null })
    .where(
      and(
        eq(galleryViewers.galleryId, viewer.galleryId),
        eq(galleryViewers.viewerId, viewer.viewerId),
      ),
    )
    .returning();
  return rows[0] as GalleryViewer;
}

export async function removeViewer(tx: StudioTx, id: string, now: Date): Promise<void> {
  await tx.update(galleryViewers).set({ removedAt: now }).where(eq(galleryViewers.id, id));
}

export interface GalleryViewerRow extends GalleryViewer {
  email: string;
  clientId: string | null;
  favourites: number;
}

/** Who may look at a gallery, with their address and how many favourites they have. */
export async function viewersOf(tx: StudioTx, galleryId: string): Promise<GalleryViewerRow[]> {
  const rows = await tx
    .select({
      viewer: galleryViewers,
      email: portalViewers.email,
      clientId: portalViewers.clientId,
      favourites: sql<number>`(select count(*)::int from ${galleryPicks} p
        join ${galleryPhotos} gp on gp.studio_id = p.studio_id and gp.id = p.photo_id
        join ${assets} a on a.studio_id = gp.studio_id and a.id = gp.asset_id
        where p.gallery_id = ${qualified(galleryViewers.galleryId)}
        and p.viewer_id = ${qualified(galleryViewers.viewerId)}
        and p.favourite and a.deleted_at is null)`,
    })
    .from(galleryViewers)
    .innerJoin(
      portalViewers,
      and(
        eq(portalViewers.studioId, galleryViewers.studioId),
        eq(portalViewers.id, galleryViewers.viewerId),
      ),
    )
    .where(and(eq(galleryViewers.galleryId, galleryId), isNull(galleryViewers.removedAt)))
    .orderBy(asc(galleryViewers.createdAt));
  return rows.map((row) => ({
    ...row.viewer,
    email: row.email,
    clientId: row.clientId,
    favourites: row.favourites,
  }));
}

/** One viewer of one gallery, locked, if they were not taken away. */
export async function lockViewerOf(
  tx: StudioTx,
  galleryId: string,
  viewerId: string,
): Promise<GalleryViewer | undefined> {
  const rows = await tx
    .select()
    .from(galleryViewers)
    .where(
      and(
        eq(galleryViewers.galleryId, galleryId),
        eq(galleryViewers.viewerId, viewerId),
        isNull(galleryViewers.removedAt),
      ),
    )
    .limit(1)
    .for('update');
  return rows[0];
}

export async function findViewerOf(
  tx: StudioTx,
  galleryId: string,
  viewerId: string,
): Promise<GalleryViewer | undefined> {
  const rows = await tx
    .select()
    .from(galleryViewers)
    .where(
      and(
        eq(galleryViewers.galleryId, galleryId),
        eq(galleryViewers.viewerId, viewerId),
        isNull(galleryViewers.removedAt),
      ),
    )
    .limit(1);
  return rows[0];
}

export async function markViewersSent(tx: StudioTx, ids: string[], now: Date): Promise<void> {
  if (ids.length === 0) return;
  await tx.update(galleryViewers).set({ sentAt: now }).where(inArray(galleryViewers.id, ids));
}

export async function setSubmitted(
  tx: StudioTx,
  id: string,
  submitted: { at: Date; count: number } | null,
): Promise<void> {
  await tx
    .update(galleryViewers)
    .set({ submittedAt: submitted?.at ?? null, submittedCount: submitted?.count ?? null })
    .where(eq(galleryViewers.id, id));
}

/** The sent galleries a viewer may look at, newest first. */
export async function galleriesOfViewer(tx: StudioTx, viewerId: string): Promise<Gallery[]> {
  const rows = await tx
    .select({ gallery: galleries })
    .from(galleryViewers)
    .innerJoin(
      galleries,
      and(
        eq(galleries.studioId, galleryViewers.studioId),
        eq(galleries.id, galleryViewers.galleryId),
      ),
    )
    .where(
      and(
        eq(galleryViewers.viewerId, viewerId),
        isNull(galleryViewers.removedAt),
        isNotNull(galleries.sentAt),
        isNull(galleries.deletedAt),
      ),
    )
    .orderBy(desc(galleries.sentAt));
  return rows.map((row) => row.gallery);
}

/** How many guests the client added to a gallery: the client may add a few. */
export async function countClientGuests(tx: StudioTx, galleryId: string): Promise<number> {
  const rows = await tx
    .select({ n: count() })
    .from(galleryViewers)
    .where(
      and(
        eq(galleryViewers.galleryId, galleryId),
        eq(galleryViewers.addedBy, 'client'),
        isNull(galleryViewers.removedAt),
      ),
    );
  return rows[0]?.n ?? 0;
}

export * from './gallery-picks.ts';
