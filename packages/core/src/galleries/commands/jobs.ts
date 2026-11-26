/**
 * The jobs app's side of galleries (ADR 0054): what a ZIP holds and that it
 * was built, what the owners are told of a selection, and the daily sweep's
 * reminders before a gallery closes and erasing of old ZIPs. The job does the
 * work that needs storage and email; these decide and record.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { PIPELINE_VERSION } from '../../media/domain/assets.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { galleryPath, sentLinkExpiry } from '../../portal/domain/portal.ts';
import {
  downloadName,
  gallerySizeKey,
  remindFrom,
  zipContents,
  zipEntryNames,
  zipsMadeBefore,
} from '../domain/galleries.ts';

export const galleryZipJob = defineCommand({
  name: 'gallery.zip-job',
  summary: 'What a ZIP of a gallery holds: each file’s key and its name inside the ZIP.',
  input: z.strictObject({ zipId: z.uuid() }),
  output: z.strictObject({
    /** Built, failed or erased already: nothing left to do. */
    pending: z.boolean(),
    /** The gallery changed since the ZIP was asked for: it is not built, and the client asks again. */
    changed: z.boolean(),
    objectKey: z.string(),
    entries: z.array(z.strictObject({ key: z.string(), name: z.string() })),
  }),
  permission: 'galleries:deliver',
  effect: 'read',
  async handler(ctx, { zipId }) {
    const zip = await queries.galleries.findZipById(ctx.tx, zipId);
    if (zip === undefined) throw new CommandError('not_found', 'zip');
    if (zip.status !== 'building' || zip.erasedAt !== null) {
      return { pending: false, changed: false, objectKey: zip.objectKey, entries: [] };
    }
    // A ZIP is only ever asked for of downloads that exist.
    const downloads = zip.downloads === 'web' ? 'web' : 'original';
    const photos = (await queries.galleries.photosOf(ctx.tx, zip.galleryId)).filter(
      (photo) => photo.status === 'ready' && photo.pipelineVersion !== null,
    );
    // The gallery changed since the ZIP was asked for: build it of what it held then, or not at all.
    const contents = zipContents(
      photos.map((photo) => photo.assetId),
      downloads,
      PIPELINE_VERSION,
    );
    if (contents !== zip.contents) {
      return { pending: false, changed: true, objectKey: zip.objectKey, entries: [] };
    }
    const files = [];
    for (const photo of photos) {
      const asset = await queries.media.findAsset(ctx.tx, photo.assetId);
      if (asset === undefined) throw new CommandError('not_found', 'photo');
      files.push({
        key:
          downloads === 'original'
            ? asset.originalKey
            : gallerySizeKey(photo.publicId, photo.pipelineVersion ?? PIPELINE_VERSION, {
                kind: 'web',
              }),
        name: downloadName(asset.fileName, downloads),
      });
    }
    const names = zipEntryNames(files.map((file) => file.name));
    return {
      pending: true,
      changed: false,
      objectKey: zip.objectKey,
      entries: files.map((file, index) => ({ key: file.key, name: names[index] ?? file.name })),
    };
  },
});

export const galleryZipDone = defineCommand({
  name: 'gallery.zip-done',
  summary: 'Record that a ZIP was built, or why it could not be.',
  input: z.strictObject({
    zipId: z.uuid(),
    byteSize: z.int().min(1).nullable(),
    failure: z.enum(['missing_file', 'changed']).nullable(),
  }),
  output: z.strictObject({ recorded: z.boolean() }),
  permission: 'galleries:deliver',
  effect: 'write',
  async handler(ctx, { zipId, byteSize, failure }) {
    const result = byteSize !== null ? { byteSize } : { failure: failure ?? 'missing_file' };
    const done = await queries.galleries.finishZip(ctx.tx, zipId, result, ctx.now);
    ctx.entity('gallery-zip', zipId);
    return { recorded: done !== undefined };
  },
});

export const gallerySelectionNotice = defineCommand({
  name: 'gallery.selection-notice',
  summary: 'Load what the owners are told when a viewer sends their selection.',
  input: z.strictObject({ galleryId: z.uuid(), viewerId: z.uuid() }),
  output: z.strictObject({
    deliverable: z.boolean(),
    to: z.array(z.string()),
    studioSlug: z.string(),
    studioName: z.string(),
    locale: localeSchema,
    galleryTitle: z.string(),
    viewerEmail: z.string(),
    count: z.int(),
    submittedAt: z.iso.datetime().nullable(),
  }),
  permission: 'galleries:deliver',
  effect: 'read',
  async handler(ctx, { galleryId, viewerId }) {
    const gallery = await queries.galleries.findGallery(ctx.tx, galleryId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const viewer = await queries.portal.findViewer(ctx.tx, viewerId);
    if (gallery === undefined || studio === undefined || viewer === undefined) {
      throw new CommandError('not_found', 'gallery');
    }
    const seat = await queries.galleries.findViewerOf(ctx.tx, gallery.id, viewer.id);
    const owners = (await queries.members.listMembers(ctx.tx))
      .filter((member) => member.role === 'owner')
      .map((member) => member.email);
    return {
      deliverable: seat?.submittedAt !== null && seat !== undefined && owners.length > 0,
      to: owners,
      studioSlug: studio.slug,
      studioName: studio.name,
      locale: localeSchema.catch('en').parse(studio.defaultLocale),
      galleryTitle: gallery.title,
      viewerEmail: viewer.email,
      count: seat?.submittedCount ?? 0,
      submittedAt: seat?.submittedAt?.toISOString() ?? null,
    };
  },
});

export const galleryDue = defineCommand({
  name: 'gallery.due',
  summary: 'The galleries to remind about before they close, and the ZIPs old enough to erase.',
  input: z.strictObject({}),
  output: z.strictObject({
    remind: z.array(z.uuid()),
    zips: z.array(z.strictObject({ zipId: z.uuid(), objectKey: z.string() })),
  }),
  permission: 'galleries:deliver',
  effect: 'read',
  async handler(ctx) {
    const remind = await queries.galleries.galleriesToRemind(ctx.tx, ctx.now, remindFrom(ctx.now));
    const zips = await queries.galleries.zipsMadeBefore(ctx.tx, zipsMadeBefore(ctx.now));
    return {
      remind: remind.filter((gallery) => gallery.sendApprovalId !== null).map((g) => g.id),
      zips: zips.map((zip) => ({ zipId: zip.id, objectKey: zip.objectKey })),
    };
  },
});

export const galleryRemind = defineCommand({
  name: 'gallery.remind',
  summary:
    'Remind the people a gallery was sent to that it closes soon, under the send a person approved.',
  input: z.strictObject({ galleryId: z.uuid() }),
  output: z.strictObject({ reminded: z.int() }),
  permission: 'galleries:deliver',
  effect: 'write',
  async handler(ctx, { galleryId }) {
    const gallery = await queries.galleries.lockGallery(ctx.tx, galleryId);
    if (gallery === undefined) throw new CommandError('not_found', 'gallery');
    // Once, while it is still open and somebody approved sending it; anything else is left alone.
    if (
      gallery.remindedAt !== null ||
      gallery.deletedAt !== null ||
      gallery.sendApprovalId === null ||
      gallery.openUntil === null ||
      gallery.openUntil.getTime() <= ctx.now.getTime()
    ) {
      return { reminded: 0 };
    }
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const locale = localeSchema.catch('en').parse(studio?.defaultLocale);
    // Only those the studio's send emailed: a guest the client added is never emailed by us.
    const sent = (await queries.galleries.viewersOf(ctx.tx, gallery.id)).filter(
      (viewer) => viewer.sentAt !== null,
    );
    for (const viewer of sent) {
      const link = await queries.portal.insertLink(ctx.tx, {
        studioId: ctx.studioId,
        viewerId: viewer.viewerId,
        kind: 'reminder',
        landing: galleryPath(gallery.ref),
        locale,
        expiresAt: sentLinkExpiry(ctx.now),
        createdAt: ctx.now,
      });
      await ctx.emit('portal/link.created', { studioId: ctx.studioId, linkId: link.id });
    }
    await queries.galleries.updateGallery(ctx.tx, gallery.id, { remindedAt: ctx.now }, ctx.now);
    ctx.entity('gallery', gallery.id);
    return { reminded: sent.length };
  },
});

export const galleryZipErased = defineCommand({
  name: 'gallery.zip-erased',
  summary: 'Record that an old ZIP was erased from storage.',
  input: z.strictObject({ zipId: z.uuid() }),
  output: z.strictObject({ erased: z.literal(true) }),
  permission: 'galleries:deliver',
  effect: 'write',
  async handler(ctx, { zipId }) {
    await queries.galleries.markZipErased(ctx.tx, zipId, ctx.now);
    ctx.entity('gallery-zip', zipId);
    return { erased: true as const };
  },
});
