/**
 * Galleries in the admin (ADR 0054): the list, one gallery with its
 * photographs and viewers, making one, its settings, and removing it with undo.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, publicToken } from '../../kernel/index.ts';
import {
  closesAfter,
  lastOpenDay,
  openness,
  settingsSchema,
  titleSchema,
} from '../domain/galleries.ts';

const opennessSchema = z.enum(['draft', 'open', 'closed']);

const listItem = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  clientName: z.string(),
  state: opennessSchema,
  sentAt: z.iso.datetime().nullable(),
  openUntil: z.iso.datetime().nullable(),
  photoCount: z.int(),
  viewerCount: z.int(),
  submittedCount: z.int(),
  removed: z.boolean(),
});

const toListItem = (row: queries.galleries.GalleryRow, now: Date): z.input<typeof listItem> => ({
  id: row.id,
  title: row.title,
  clientName: row.clientName,
  state: openness(row, now),
  sentAt: row.sentAt?.toISOString() ?? null,
  openUntil: row.openUntil?.toISOString() ?? null,
  photoCount: row.photoCount,
  viewerCount: row.viewerCount,
  submittedCount: row.submittedCount,
  removed: row.deletedAt !== null,
});

export const galleryList = defineCommand({
  name: 'gallery.list',
  summary: 'List the studio’s galleries, newest first, or the removed ones.',
  input: z.strictObject({ removed: z.boolean().default(false) }),
  output: z.array(listItem),
  permission: 'galleries:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, { removed }) {
    return (await queries.galleries.listGalleries(ctx.tx, { removed })).map((row) =>
      toListItem(row, ctx.now),
    );
  },
});

export const galleryCreate = defineCommand({
  name: 'gallery.create',
  summary: 'Make an empty gallery for a client.',
  input: z.strictObject({ clientId: z.uuid(), title: titleSchema }),
  output: z.strictObject({ galleryId: z.uuid() }),
  permission: 'galleries:edit',
  effect: 'write',
  async handler(ctx, { clientId, title }) {
    const client = await queries.clients.findClient(ctx.tx, clientId);
    if (client === undefined || client.deletedAt !== null) {
      throw new CommandError('not_found', 'client');
    }
    const gallery = await queries.galleries.insertGallery(ctx.tx, {
      studioId: ctx.studioId,
      clientId,
      ref: publicToken(),
      title,
    });
    ctx.entity('gallery', gallery.id);
    return { galleryId: gallery.id };
  },
});

const photoDto = z.strictObject({
  assetId: z.uuid(),
  publicId: z.string(),
  status: z.enum(['uploading', 'processing', 'ready', 'failed']),
  fileName: z.string(),
  width: z.int().nullable(),
  height: z.int().nullable(),
  blur: z.string().nullable(),
  pipelineVersion: z.int().nullable(),
  failure: z.string().nullable(),
});

export const galleryAdminDto = z.strictObject({
  id: z.uuid(),
  ref: z.string(),
  title: z.string(),
  clientId: z.uuid(),
  clientName: z.string(),
  clientEmail: z.string().nullable(),
  state: opennessSchema,
  removed: z.boolean(),
  watermark: z.boolean(),
  downloads: z.enum(['original', 'web', 'none']),
  selecting: z.boolean(),
  selectionMax: z.int().nullable(),
  /** The last open day on the studio's clock, as set or as it follows from the send. */
  lastDay: z.iso.date().nullable(),
  sentAt: z.iso.datetime().nullable(),
  timeZone: z.string(),
  photos: z.array(photoDto),
  removedPhotos: z.int(),
  viewers: z.array(
    z.strictObject({
      id: z.uuid(),
      email: z.string(),
      isClient: z.boolean(),
      addedBy: z.enum(['studio', 'client']),
      sentAt: z.iso.datetime().nullable(),
      submittedAt: z.iso.datetime().nullable(),
      submittedCount: z.int().nullable(),
      /** The public names of the photographs they marked as favourites. */
      favourites: z.array(z.string()),
    }),
  ),
});

export const galleryView = defineCommand({
  name: 'gallery.view',
  summary: 'One gallery with its photographs, its settings and who may look at it.',
  input: z.strictObject({ galleryId: z.uuid() }),
  output: galleryAdminDto,
  permission: 'galleries:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, { galleryId }) {
    const gallery = await queries.galleries.findGallery(ctx.tx, galleryId);
    if (gallery === undefined) throw new CommandError('not_found', 'gallery');
    const client = await queries.clients.findClient(ctx.tx, gallery.clientId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const timeZone = studio?.timeZone ?? 'UTC';
    const photos = await queries.galleries.photosOf(ctx.tx, gallery.id);
    const removed = await queries.galleries.photosOf(ctx.tx, gallery.id, { removed: true });
    const publicIdOf = new Map(photos.map((photo) => [photo.id, photo.publicId]));
    const viewers = [];
    for (const viewer of await queries.galleries.viewersOf(ctx.tx, gallery.id)) {
      const picks = await queries.galleries.picksOf(ctx.tx, gallery.id, viewer.viewerId);
      viewers.push({
        id: viewer.id,
        email: viewer.email,
        isClient: viewer.clientId === gallery.clientId,
        addedBy: viewer.addedBy as 'studio' | 'client',
        sentAt: viewer.sentAt?.toISOString() ?? null,
        submittedAt: viewer.submittedAt?.toISOString() ?? null,
        submittedCount: viewer.submittedCount,
        favourites: picks.flatMap((pick) => {
          const publicId = pick.favourite ? publicIdOf.get(pick.photoId) : undefined;
          return publicId === undefined ? [] : [publicId];
        }),
      });
    }
    return {
      id: gallery.id,
      ref: gallery.ref,
      title: gallery.title,
      clientId: gallery.clientId,
      clientName: client === undefined ? '' : `${client.firstName} ${client.lastName}`.trim(),
      clientEmail: client?.email ?? null,
      state: openness(gallery, ctx.now),
      removed: gallery.deletedAt !== null,
      watermark: gallery.watermark,
      downloads: gallery.downloads,
      selecting: gallery.selecting,
      selectionMax: gallery.selectionMax,
      lastDay: gallery.openUntil === null ? null : lastOpenDay(gallery.openUntil, timeZone),
      sentAt: gallery.sentAt?.toISOString() ?? null,
      timeZone,
      photos: photos.map((photo) => ({
        assetId: photo.assetId,
        publicId: photo.publicId,
        status: photo.status as z.infer<typeof photoDto>['status'],
        fileName: photo.fileName,
        width: photo.width,
        height: photo.height,
        blur: photo.blur,
        pipelineVersion: photo.pipelineVersion,
        failure: photo.failure,
      })),
      removedPhotos: removed.length,
      // The client first, then the guests in the order they were added.
      viewers: viewers.sort((a, b) => Number(b.isClient) - Number(a.isClient)),
    };
  },
});

export const galleryUpdate = defineCommand({
  name: 'gallery.update',
  summary: 'Change a gallery’s title and settings: watermark, downloads, selection, last open day.',
  input: settingsSchema.and(z.strictObject({ galleryId: z.uuid() })),
  output: z.strictObject({ galleryId: z.uuid() }),
  permission: 'galleries:edit',
  effect: 'write',
  async handler(ctx, input) {
    const gallery = await queries.galleries.lockGallery(ctx.tx, input.galleryId);
    if (gallery === undefined || gallery.deletedAt !== null) {
      throw new CommandError('not_found', 'gallery');
    }
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    let openUntil = gallery.sentAt === null ? null : gallery.openUntil;
    if (input.openUntil !== null) {
      const closes = closesAfter(input.openUntil, studio?.timeZone ?? 'UTC');
      if (closes === undefined) throw new CommandError('invalid_input', 'open_until');
      openUntil = closes;
    }
    await queries.galleries.updateGallery(
      ctx.tx,
      gallery.id,
      {
        title: input.title,
        watermark: input.watermark,
        downloads: input.downloads,
        selecting: input.selecting,
        selectionMax: input.selectionMax,
        openUntil,
      },
      ctx.now,
    );
    ctx.entity('gallery', gallery.id);
    return { galleryId: gallery.id };
  },
});

export const galleryRemove = defineCommand({
  name: 'gallery.remove',
  summary: 'Remove a gallery, or put it back. Nobody can open it while it is removed.',
  input: z.strictObject({ galleryId: z.uuid(), removed: z.boolean() }),
  output: z.strictObject({ removed: z.boolean() }),
  permission: 'galleries:edit',
  effect: 'write',
  async handler(ctx, { galleryId, removed }) {
    const gallery = await queries.galleries.lockGallery(ctx.tx, galleryId);
    if (gallery === undefined) throw new CommandError('not_found', 'gallery');
    await queries.galleries.updateGallery(
      ctx.tx,
      galleryId,
      { deletedAt: removed ? ctx.now : null },
      ctx.now,
    );
    ctx.entity('gallery', galleryId);
    return { removed };
  },
});
