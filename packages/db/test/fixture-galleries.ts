/**
 * The portal and gallery rows of a fixture studio (ADRs 0053, 0054): the
 * client as a viewer with a used link and a session, a gallery with one
 * photograph, a guest, a pick, a submitted selection and a ZIP.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { queries, type StudioTx } from '../src/index.ts';
import { fixturePrints } from './fixture-prints.ts';

export async function fixtureGalleries(
  tx: StudioTx,
  f: { studioId: string; slug: string; clientId: string; ownerId: string; now: Date },
): Promise<void> {
  const viewer = await queries.portal.ensureViewer(tx, {
    studioId: f.studioId,
    email: `client@${f.slug}.example`,
    emailKey: `client@${f.slug}.example`,
    clientId: f.clientId,
  });
  const guest = await queries.portal.ensureViewer(tx, {
    studioId: f.studioId,
    email: `guest@${f.slug}.example`,
    emailKey: `guest@${f.slug}.example`,
    clientId: null,
  });
  const link = await queries.portal.insertLink(tx, {
    studioId: f.studioId,
    viewerId: viewer.id,
    kind: 'asked',
    landing: '/_portal',
    locale: 'de',
    expiresAt: new Date(f.now.getTime() + 15 * 60_000),
    createdAt: f.now,
  });
  await queries.portal.keepLinkToken(tx, link.id, `fixture-link-hash-${f.slug}`, f.now);
  await queries.portal.markLinkUsed(tx, link.id, f.now);
  await queries.portal.insertSession(tx, {
    studioId: f.studioId,
    viewerId: viewer.id,
    linkId: link.id,
    tokenHash: `fixture-session-hash-${f.slug}`,
    expiresAt: new Date(f.now.getTime() + 30 * 86_400_000),
  });

  const gallery = await queries.galleries.insertGallery(tx, {
    studioId: f.studioId,
    clientId: f.clientId,
    ref: randomBytes(16).toString('hex'),
    title: `Fixture gallery of ${f.slug}`,
    sentAt: f.now,
    openUntil: new Date(f.now.getTime() + 90 * 86_400_000),
  });
  const assetId = randomUUID();
  await queries.media.insertAsset(tx, {
    id: assetId,
    studioId: f.studioId,
    publicId: randomBytes(16).toString('hex'),
    fileName: `gallery-fixture-of-${f.slug}.jpg`,
    contentType: 'image/jpeg',
    byteSize: 1024,
    originalKey: `studios/${f.studioId}/assets/${assetId}/original`,
    purpose: 'gallery',
    createdByType: 'user',
    createdById: f.ownerId,
  });
  const photo = await queries.galleries.addPhoto(tx, {
    studioId: f.studioId,
    galleryId: gallery.id,
    assetId,
  });
  const seen = await queries.galleries.addViewer(tx, {
    studioId: f.studioId,
    galleryId: gallery.id,
    viewerId: viewer.id,
    addedBy: 'studio',
  });
  await queries.galleries.addViewer(tx, {
    studioId: f.studioId,
    galleryId: gallery.id,
    viewerId: guest.id,
    addedBy: 'client',
  });
  await queries.galleries.markViewersSent(tx, [seen.id], f.now);
  await queries.galleries.setPick(
    tx,
    {
      studioId: f.studioId,
      galleryId: gallery.id,
      viewerId: viewer.id,
      photoId: photo.id,
      favourite: true,
      stars: 4,
    },
    f.now,
  );
  await queries.galleries.setSubmitted(tx, seen.id, { at: f.now, count: 1 });
  const zipId = randomUUID();
  await queries.galleries.insertZip(tx, {
    id: zipId,
    studioId: f.studioId,
    galleryId: gallery.id,
    contents: 'fixture',
    downloads: 'original',
    photoCount: 1,
    objectKey: `studios/${f.studioId}/galleries/${gallery.id}/zips/${zipId}.zip`,
  });
  await fixturePrints(tx, {
    studioId: f.studioId,
    slug: f.slug,
    galleryId: gallery.id,
    viewerId: viewer.id,
    assetId,
    now: f.now,
  });
}
