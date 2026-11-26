/**
 * What each viewer of a gallery picked, and the ZIPs built of a gallery
 * (ADR 0054). Part of `queries.galleries`.
 */
import { and, desc, eq, isNull, lte } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { galleryPicks, galleryZips, type GalleryDownloads } from '../schema/index.ts';

export type GalleryPick = typeof galleryPicks.$inferSelect;
export type GalleryZip = typeof galleryZips.$inferSelect;

// ── Picks ───────────────────────────────────────────────────────────────────

export async function picksOf(
  tx: StudioTx,
  galleryId: string,
  viewerId: string,
): Promise<GalleryPick[]> {
  return tx
    .select()
    .from(galleryPicks)
    .where(and(eq(galleryPicks.galleryId, galleryId), eq(galleryPicks.viewerId, viewerId)));
}

/** Sets what one viewer thinks of one photograph. What is not named stays as it was. */
export async function setPick(
  tx: StudioTx,
  pick: {
    studioId: string;
    galleryId: string;
    viewerId: string;
    photoId: string;
    favourite?: boolean;
    stars?: number | null;
  },
  now: Date,
): Promise<GalleryPick> {
  const change = {
    ...(pick.favourite === undefined ? {} : { favourite: pick.favourite }),
    ...(pick.stars === undefined ? {} : { stars: pick.stars }),
    updatedAt: now,
  };
  const rows = await tx
    .insert(galleryPicks)
    .values({
      studioId: pick.studioId,
      galleryId: pick.galleryId,
      viewerId: pick.viewerId,
      photoId: pick.photoId,
      favourite: pick.favourite ?? false,
      stars: pick.stars ?? null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [galleryPicks.studioId, galleryPicks.viewerId, galleryPicks.photoId],
      set: change,
    })
    .returning();
  return rows[0] as GalleryPick;
}

// ── ZIPs ────────────────────────────────────────────────────────────────────

/** The newest ZIP of these contents that is not erased, if any. */
export async function findZip(
  tx: StudioTx,
  galleryId: string,
  contents: string,
): Promise<GalleryZip | undefined> {
  const rows = await tx
    .select()
    .from(galleryZips)
    .where(
      and(
        eq(galleryZips.galleryId, galleryId),
        eq(galleryZips.contents, contents),
        isNull(galleryZips.erasedAt),
      ),
    )
    .orderBy(desc(galleryZips.createdAt))
    .limit(1);
  return rows[0];
}

export async function findZipById(tx: StudioTx, id: string): Promise<GalleryZip | undefined> {
  const rows = await tx.select().from(galleryZips).where(eq(galleryZips.id, id)).limit(1);
  return rows[0];
}

export async function insertZip(
  tx: StudioTx,
  zip: {
    id: string;
    studioId: string;
    galleryId: string;
    contents: string;
    downloads: Exclude<GalleryDownloads, 'none'>;
    photoCount: number;
    objectKey: string;
  },
): Promise<GalleryZip> {
  const rows = await tx.insert(galleryZips).values(zip).returning();
  return rows[0] as GalleryZip;
}

export async function finishZip(
  tx: StudioTx,
  id: string,
  result: { byteSize: number } | { failure: string },
  now: Date,
): Promise<GalleryZip | undefined> {
  const rows = await tx
    .update(galleryZips)
    .set(
      'byteSize' in result
        ? { status: 'ready', byteSize: result.byteSize, readyAt: now }
        : { status: 'failed', failure: result.failure },
    )
    .where(and(eq(galleryZips.id, id), eq(galleryZips.status, 'building')))
    .returning();
  return rows[0];
}

/** ZIPs made before a moment and still kept: for the daily sweep. */
export async function zipsMadeBefore(tx: StudioTx, before: Date): Promise<GalleryZip[]> {
  return tx
    .select()
    .from(galleryZips)
    .where(and(isNull(galleryZips.erasedAt), lte(galleryZips.createdAt, before)));
}

export async function markZipErased(tx: StudioTx, id: string, now: Date): Promise<void> {
  await tx.update(galleryZips).set({ erasedAt: now }).where(eq(galleryZips.id, id));
}
