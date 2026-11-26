/**
 * Putting a gallery together and sending it (ADR 0054): a photograph uploaded
 * into it, the guests the studio adds, a viewer taken away or their selection
 * reopened, and the send, which is a proposal a person approves.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand, publicToken, uuidv7 } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { originalKey, partSizeFor, UPLOAD_TYPES, uploadSchema } from '../../media/domain/assets.ts';
import { emailSchema } from '../../members/domain/invitation.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { galleryPath, sentLinkExpiry } from '../../portal/domain/portal.ts';
import { lastOpenDay, openUntilAfterSend, PHOTOS_MAX } from '../domain/galleries.ts';

const openGallery = async (tx: Parameters<typeof queries.galleries.lockGallery>[0], id: string) => {
  const gallery = await queries.galleries.lockGallery(tx, id);
  if (gallery === undefined || gallery.deletedAt !== null) {
    throw new CommandError('not_found', 'gallery');
  }
  return gallery;
};

export const galleryBeginUpload = defineCommand({
  name: 'gallery.begin-upload',
  summary:
    'Record a photograph about to be uploaded into a gallery, and say where it will be stored.',
  input: uploadSchema.extend({ galleryId: z.uuid() }),
  output: z.strictObject({
    assetId: z.uuid(),
    key: z.string(),
    contentType: z.enum(UPLOAD_TYPES),
    byteSize: z.int(),
    partSize: z.int().nullable(),
  }),
  permission: 'galleries:edit',
  effect: 'write',
  async handler(ctx, input) {
    const gallery = await openGallery(ctx.tx, input.galleryId);
    const photos = await queries.galleries.photosOf(ctx.tx, gallery.id);
    if (photos.length >= PHOTOS_MAX) throw new CommandError('conflict', 'gallery_full');
    const id = uuidv7(ctx.now);
    const asset = await queries.media.insertAsset(ctx.tx, {
      id,
      studioId: ctx.studioId,
      publicId: publicToken(),
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.byteSize,
      originalKey: originalKey(ctx.studioId, id),
      purpose: 'gallery',
      createdByType: ctx.actor.kind,
      createdById: actorId(ctx.actor),
    });
    await queries.galleries.addPhoto(ctx.tx, {
      studioId: ctx.studioId,
      galleryId: gallery.id,
      assetId: asset.id,
    });
    ctx.entity('gallery', gallery.id);
    return {
      assetId: asset.id,
      key: asset.originalKey,
      contentType: input.contentType,
      byteSize: asset.byteSize,
      partSize: partSizeFor(asset.byteSize),
    };
  },
});

export const galleryAddGuest = defineCommand({
  name: 'gallery.add-guest',
  summary: 'Let somebody else look at a gallery: they are emailed with its next send.',
  input: z.strictObject({ galleryId: z.uuid(), email: emailSchema }),
  output: z.strictObject({ viewerId: z.uuid() }),
  permission: 'galleries:edit',
  effect: 'write',
  async handler(ctx, { galleryId, email }) {
    const gallery = await openGallery(ctx.tx, galleryId);
    const key = emailKey(email);
    if (key === null) throw new CommandError('invalid_input', 'email');
    const client = await queries.portal.clientWithAddress(ctx.tx, key);
    const viewer = await queries.portal.ensureViewer(ctx.tx, {
      studioId: ctx.studioId,
      email,
      emailKey: key,
      clientId: client?.id ?? null,
    });
    const added = await queries.galleries.addViewer(ctx.tx, {
      studioId: ctx.studioId,
      galleryId: gallery.id,
      viewerId: viewer.id,
      addedBy: 'studio',
    });
    ctx.entity('gallery-viewer', added.id);
    return { viewerId: added.id };
  },
});

export const galleryRemoveViewer = defineCommand({
  name: 'gallery.remove-viewer',
  summary:
    'Stop somebody looking at a gallery. Their picks stay, and adding them again brings them back.',
  input: z.strictObject({ galleryId: z.uuid(), viewerId: z.uuid() }),
  output: z.strictObject({ removed: z.literal(true) }),
  permission: 'galleries:edit',
  effect: 'write',
  async handler(ctx, { galleryId, viewerId }) {
    const gallery = await openGallery(ctx.tx, galleryId);
    const viewers = await queries.galleries.viewersOf(ctx.tx, gallery.id);
    const viewer = viewers.find((each) => each.id === viewerId);
    if (viewer === undefined) throw new CommandError('not_found', 'viewer');
    // The client is who the gallery is for: they stay.
    if (viewer.clientId === gallery.clientId) throw new CommandError('conflict', 'client_stays');
    await queries.galleries.removeViewer(ctx.tx, viewer.id, ctx.now);
    ctx.entity('gallery-viewer', viewer.id);
    return { removed: true as const };
  },
});

export const galleryReopenSelection = defineCommand({
  name: 'gallery.reopen-selection',
  summary: 'Let a viewer change and send their selection again.',
  input: z.strictObject({ galleryId: z.uuid(), viewerId: z.uuid() }),
  output: z.strictObject({ reopened: z.literal(true) }),
  permission: 'galleries:edit',
  effect: 'write',
  async handler(ctx, { galleryId, viewerId }) {
    const gallery = await openGallery(ctx.tx, galleryId);
    const viewers = await queries.galleries.viewersOf(ctx.tx, gallery.id);
    const viewer = viewers.find((each) => each.id === viewerId);
    if (viewer === undefined) throw new CommandError('not_found', 'viewer');
    await queries.galleries.setSubmitted(ctx.tx, viewer.id, null);
    ctx.entity('gallery-viewer', viewer.id);
    return { reopened: true as const };
  },
});

/** Who a send reaches: the client, the first time, and every guest the studio added who was not emailed yet. */
async function recipientsOf(
  tx: Parameters<typeof queries.galleries.viewersOf>[0],
  gallery: { id: string; clientId: string },
) {
  const viewers = await queries.galleries.viewersOf(tx, gallery.id);
  const client = await queries.clients.findClient(tx, gallery.clientId);
  const clientKey = emailKey(client?.email);
  const clientIsViewer = viewers.some((viewer) => viewer.clientId === gallery.clientId);
  return {
    client:
      client === undefined || clientKey === null || clientIsViewer ? null : { client, clientKey },
    guests: viewers.filter((viewer) => viewer.sentAt === null && viewer.addedBy === 'studio'),
  };
}

export const gallerySend = defineCommand({
  name: 'gallery.send',
  summary:
    'Email a gallery to its client and to the guests not emailed yet, each with a link into the portal.',
  input: z.strictObject({ galleryId: z.uuid(), locale: localeSchema }),
  output: z.strictObject({ sent: z.int(), openUntil: z.iso.datetime() }),
  permission: 'galleries:send',
  effect: 'send',
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  async preview(ctx, { galleryId }) {
    const gallery = await queries.galleries.findGallery(ctx.tx, galleryId);
    if (gallery === undefined) throw new CommandError('not_found', 'gallery');
    const { client, guests } = await recipientsOf(ctx.tx, gallery);
    const photos = (await queries.galleries.photosOf(ctx.tx, gallery.id)).filter(
      (photo) => photo.status === 'ready',
    );
    const openUntil = gallery.openUntil ?? openUntilAfterSend(ctx.now);
    return {
      facts: [
        { key: 'gallery', value: gallery.title },
        { key: 'photos', value: String(photos.length) },
        // Everybody it reaches, in one fact: the client first, then the guests.
        {
          key: 'to',
          value: [
            ...(client === null ? [] : [client.client.email ?? '']),
            ...guests.map((guest) => guest.email),
          ].join(', '),
        },
        // The last open day on the studio's clock: the moment it closes is the next midnight.
        {
          key: 'lastDay',
          value: lastOpenDay(
            openUntil,
            (await queries.studios.currentStudio(ctx.tx, ctx.studioId))?.timeZone ?? 'UTC',
          ),
        },
      ],
    };
  },
  async handler(ctx, { galleryId, locale }) {
    const gallery = await openGallery(ctx.tx, galleryId);
    const photos = (await queries.galleries.photosOf(ctx.tx, gallery.id)).filter(
      (photo) => photo.status === 'ready',
    );
    if (photos.length === 0) throw new CommandError('conflict', 'no_photos');
    const { client, guests } = await recipientsOf(ctx.tx, gallery);
    const firstSend = gallery.sentAt === null;
    if (firstSend && client === null) throw new CommandError('conflict', 'client_has_no_email');

    const to: { galleryViewerId: string; viewerId: string }[] = guests.map((guest) => ({
      galleryViewerId: guest.id,
      viewerId: guest.viewerId,
    }));
    if (client !== null) {
      const viewer = await queries.portal.ensureViewer(ctx.tx, {
        studioId: ctx.studioId,
        email: client.client.email ?? '',
        emailKey: client.clientKey,
        clientId: client.client.id,
      });
      const added = await queries.galleries.addViewer(ctx.tx, {
        studioId: ctx.studioId,
        galleryId: gallery.id,
        viewerId: viewer.id,
        addedBy: 'studio',
      });
      to.unshift({ galleryViewerId: added.id, viewerId: viewer.id });
    }
    if (to.length === 0) throw new CommandError('conflict', 'nobody_to_send');

    for (const recipient of to) {
      const link = await queries.portal.insertLink(ctx.tx, {
        studioId: ctx.studioId,
        viewerId: recipient.viewerId,
        kind: 'gallery',
        landing: galleryPath(gallery.ref),
        locale,
        expiresAt: sentLinkExpiry(ctx.now),
        createdAt: ctx.now,
      });
      await ctx.emit('portal/link.created', { studioId: ctx.studioId, linkId: link.id });
    }
    await queries.galleries.markViewersSent(
      ctx.tx,
      to.map((recipient) => recipient.galleryViewerId),
      ctx.now,
    );
    const openUntil = gallery.openUntil ?? openUntilAfterSend(ctx.now);
    await queries.galleries.updateGallery(
      ctx.tx,
      gallery.id,
      {
        sentAt: gallery.sentAt ?? ctx.now,
        openUntil,
        // The reminder before it closes goes out under the newest send a person approved.
        sendApprovalId: ctx.approvalId ?? gallery.sendApprovalId,
      },
      ctx.now,
    );
    ctx.entity('gallery', gallery.id);
    return { sent: to.length, openUntil: openUntil.toISOString() };
  },
});
