/** The planting attempts of the portal and gallery tables (ADRs 0053, 0054): each must be refused by row-level security. */
import { schema, type Database } from '../src/index.ts';

const PLANTED = '01890000-0000-7000-8000-000000000001';

export const galleryPlantings = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  portal_viewers: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.portalViewers).values({
        studioId: B,
        email: 'planted@atelier-nord.example',
        emailKey: 'planted@atelier-nord.example',
      }),
    ),
  portal_links: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.portalLinks).values({
        studioId: B,
        viewerId: PLANTED,
        kind: 'asked',
        landing: '/_portal',
        locale: 'de',
        expiresAt: new Date(),
      }),
    ),
  portal_sessions: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.portalSessions).values({
        studioId: B,
        viewerId: PLANTED,
        linkId: PLANTED,
        tokenHash: 'planted',
        expiresAt: new Date(),
      }),
    ),
  galleries: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.galleries).values({
        studioId: B,
        clientId: PLANTED,
        ref: 'a'.repeat(32),
        title: 'planted',
      }),
    ),
  gallery_photos: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.galleryPhotos).values({ studioId: B, galleryId: PLANTED, assetId: PLANTED }),
    ),
  gallery_viewers: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.galleryViewers)
        .values({ studioId: B, galleryId: PLANTED, viewerId: PLANTED, addedBy: 'studio' }),
    ),
  gallery_picks: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.galleryPicks).values({
        studioId: B,
        galleryId: PLANTED,
        viewerId: PLANTED,
        photoId: PLANTED,
        favourite: true,
      }),
    ),
  gallery_zips: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.galleryZips).values({
        studioId: B,
        galleryId: PLANTED,
        contents: 'planted',
        downloads: 'original',
        photoCount: 1,
        objectKey: 'planted',
      }),
    ),
});
