/**
 * Downloading from a gallery in the portal (ADR 0054). A single photograph is
 * a redirect to an address the web app signs for five minutes; "download all"
 * asks for a ZIP that a job builds. The answers name a key in the private
 * bucket, for the web app to sign. They are never drawn on a page.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, publicToken, uuidv7 } from '../../kernel/index.ts';
import { PIPELINE_VERSION } from '../../media/domain/assets.ts';
import { portalActorOf } from '../../portal/commands/sign-in.ts';
import {
  downloadName,
  gallerySizeKey,
  openness,
  zipContents,
  zipKey,
  zipName,
} from '../domain/galleries.ts';
import { viewersGallery } from './portal.ts';

const refSchema = z.string().regex(/^[a-f0-9]{32}$/);

export const galleryDownload = defineCommand({
  name: 'gallery.download',
  summary: 'Where one photograph of a gallery can be downloaded from, and what it is called.',
  input: z.strictObject({ ref: refSchema, photo: z.string().regex(/^[a-f0-9]{32}$/) }),
  output: z.strictObject({ key: z.string(), name: z.string() }),
  permission: 'galleries:read',
  effect: 'read',
  exposure: { portal: true },
  async handler(ctx, { ref, photo }) {
    const me = portalActorOf(ctx.actor);
    const { gallery } = await viewersGallery(ctx.tx, me, ref);
    if (openness(gallery, ctx.now) !== 'open') throw new CommandError('conflict', 'gallery_closed');
    if (gallery.downloads === 'none') throw new CommandError('forbidden', 'no_downloads');
    const found = (await queries.galleries.photosOf(ctx.tx, gallery.id)).find(
      (each) => each.publicId === photo && each.status === 'ready',
    );
    const asset =
      found === undefined ? undefined : await queries.media.findAsset(ctx.tx, found.assetId);
    if (found === undefined || asset === undefined || found.pipelineVersion === null) {
      throw new CommandError('not_found', 'photo');
    }
    return {
      key:
        gallery.downloads === 'original'
          ? asset.originalKey
          : gallerySizeKey(found.publicId, found.pipelineVersion, { kind: 'web' }),
      name: downloadName(asset.fileName, gallery.downloads),
    };
  },
});

const zipStateSchema = z.strictObject({
  state: z.enum(['none', 'building', 'ready', 'failed']),
  /** Where a ready ZIP lies, for the web app to sign. */
  key: z.string().nullable(),
  name: z.string(),
  photoCount: z.int(),
  byteSize: z.int().nullable(),
});

/** What the gallery offers for "download all" now: its photographs in order, and the ZIP of exactly those. */
async function currentZip(
  tx: Parameters<typeof queries.galleries.photosOf>[0],
  gallery: { id: string; downloads: 'original' | 'web' | 'none' },
) {
  if (gallery.downloads === 'none') throw new CommandError('forbidden', 'no_downloads');
  const photos = (await queries.galleries.photosOf(tx, gallery.id)).filter(
    (photo) => photo.status === 'ready',
  );
  if (photos.length === 0) throw new CommandError('conflict', 'no_photos');
  const contents = zipContents(
    photos.map((photo) => photo.assetId),
    gallery.downloads,
    PIPELINE_VERSION,
  );
  return {
    downloads: gallery.downloads,
    photos,
    contents,
    zip: await queries.galleries.findZip(tx, gallery.id, contents),
  };
}

export const galleryZipState = defineCommand({
  name: 'gallery.zip-state',
  summary: 'Whether the ZIP of a gallery’s downloads is being built, ready or failed.',
  input: z.strictObject({ ref: refSchema }),
  output: zipStateSchema,
  permission: 'galleries:read',
  effect: 'read',
  exposure: { portal: true },
  async handler(ctx, { ref }) {
    const me = portalActorOf(ctx.actor);
    const { gallery } = await viewersGallery(ctx.tx, me, ref);
    if (openness(gallery, ctx.now) !== 'open') throw new CommandError('conflict', 'gallery_closed');
    const { photos, zip } = await currentZip(ctx.tx, gallery);
    return {
      state: zip === undefined ? ('none' as const) : zip.status,
      key: zip?.status === 'ready' ? zip.objectKey : null,
      name: zipName(gallery.title),
      photoCount: photos.length,
      byteSize: zip?.byteSize ?? null,
    };
  },
});

export const galleryRequestZip = defineCommand({
  name: 'gallery.request-zip',
  summary: 'Ask for a ZIP of a gallery’s downloads. One that holds the same is used again.',
  input: z.strictObject({ ref: refSchema }),
  output: z.strictObject({ state: z.enum(['building', 'ready']) }),
  permission: 'galleries:read',
  effect: 'write',
  exposure: { portal: true },
  async handler(ctx, { ref }) {
    const me = portalActorOf(ctx.actor);
    const { gallery } = await viewersGallery(ctx.tx, me, ref);
    if (openness(gallery, ctx.now) !== 'open') throw new CommandError('conflict', 'gallery_closed');
    // Two presses at once make one ZIP: the gallery is locked while it is decided.
    await queries.galleries.lockGallery(ctx.tx, gallery.id);
    const { downloads, photos, contents, zip } = await currentZip(ctx.tx, gallery);
    if (zip !== undefined && zip.status !== 'failed') {
      return { state: zip.status === 'ready' ? ('ready' as const) : ('building' as const) };
    }
    const made = await queries.galleries.insertZip(ctx.tx, {
      id: uuidv7(ctx.now),
      studioId: ctx.studioId,
      galleryId: gallery.id,
      contents,
      downloads,
      photoCount: photos.length,
      objectKey: zipKey(publicToken()),
    });
    await ctx.emit('gallery/zip.requested', { studioId: ctx.studioId, zipId: made.id });
    ctx.entity('gallery-zip', made.id);
    return { state: 'building' as const };
  },
});
