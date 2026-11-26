/**
 * A gallery in the portal (ADR 0054), for the viewer signed in: looking at it,
 * picking favourites and stars, sending the studio a selection, and, for the
 * client, adding a guest. Whose it is comes from the actor, never the input.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, uuidv7, type PortalActor } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { emailSchema } from '../../members/domain/invitation.ts';
import { portalActorOf } from '../../portal/commands/sign-in.ts';
import { CLIENT_GUESTS_MAX, lastOpenDay, openness, selectionProblem } from '../domain/galleries.ts';

const refSchema = z.string().regex(/^[a-f0-9]{32}$/);
const photoRefSchema = z.string().regex(/^[a-f0-9]{32}$/);

/** The gallery a viewer may look at, by its public reference; anything else is "not found". */
export async function viewersGallery(tx: StudioTx, me: PortalActor, ref: string) {
  const gallery = await queries.galleries.findGalleryByRef(tx, ref);
  if (gallery === undefined || gallery.sentAt === null || gallery.deletedAt !== null) {
    throw new CommandError('not_found', 'gallery');
  }
  const seat = await queries.galleries.findViewerOf(tx, gallery.id, me.viewerId);
  if (seat === undefined) throw new CommandError('not_found', 'gallery');
  return { gallery, seat };
}

export const galleryPortalDto = z.strictObject({
  ref: z.string(),
  title: z.string(),
  open: z.boolean(),
  lastDay: z.iso.date().nullable(),
  watermark: z.boolean(),
  downloads: z.enum(['original', 'web', 'none']),
  selecting: z.boolean(),
  selectionMax: z.int().nullable(),
  submitted: z.strictObject({ at: z.iso.datetime(), count: z.int() }).nullable(),
  favourites: z.int(),
  /** The client may add guests; a guest may not. */
  isClient: z.boolean(),
  guests: z.array(z.string()),
  photos: z.array(
    z.strictObject({
      photo: z.string(),
      width: z.int(),
      height: z.int(),
      blur: z.string(),
      pipelineVersion: z.int(),
      favourite: z.boolean(),
      stars: z.int().nullable(),
    }),
  ),
});

export const galleryPortalView = defineCommand({
  name: 'gallery.portal-view',
  summary: 'A gallery as the signed-in viewer sees it, with their own picks.',
  input: z.strictObject({ ref: refSchema }),
  output: galleryPortalDto,
  permission: 'galleries:read',
  effect: 'read',
  exposure: { portal: true },
  async handler(ctx, { ref }) {
    const me = portalActorOf(ctx.actor);
    const { gallery, seat } = await viewersGallery(ctx.tx, me, ref);
    const open = openness(gallery, ctx.now) === 'open';
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const picks = new Map(
      (await queries.galleries.picksOf(ctx.tx, gallery.id, me.viewerId)).map((pick) => [
        pick.photoId,
        pick,
      ]),
    );
    const photos = open
      ? (await queries.galleries.photosOf(ctx.tx, gallery.id)).flatMap((photo) =>
          photo.status !== 'ready' ||
          photo.width === null ||
          photo.height === null ||
          photo.blur === null ||
          photo.pipelineVersion === null
            ? []
            : [
                {
                  photo: photo.publicId,
                  width: photo.width,
                  height: photo.height,
                  blur: photo.blur,
                  pipelineVersion: photo.pipelineVersion,
                  favourite: picks.get(photo.id)?.favourite ?? false,
                  stars: picks.get(photo.id)?.stars ?? null,
                },
              ],
        )
      : [];
    const isClient = me.clientId !== null && me.clientId === gallery.clientId;
    const guests = isClient
      ? (await queries.galleries.viewersOf(ctx.tx, gallery.id))
          .filter((viewer) => viewer.addedBy === 'client')
          .map((viewer) => viewer.email)
      : [];
    return {
      ref: gallery.ref,
      title: gallery.title,
      open,
      lastDay:
        gallery.openUntil === null
          ? null
          : lastOpenDay(gallery.openUntil, studio?.timeZone ?? 'UTC'),
      watermark: gallery.watermark,
      downloads: gallery.downloads,
      selecting: gallery.selecting,
      selectionMax: gallery.selectionMax,
      submitted:
        seat.submittedAt === null
          ? null
          : { at: seat.submittedAt.toISOString(), count: seat.submittedCount ?? 0 },
      favourites: photos.filter((photo) => photo.favourite).length,
      isClient,
      guests,
      photos,
    };
  },
});

/** An open gallery whose viewer may still change their picks. */
async function pickable(tx: StudioTx, me: PortalActor, ref: string, now: Date) {
  const { gallery } = await viewersGallery(tx, me, ref);
  if (openness(gallery, now) !== 'open') throw new CommandError('conflict', 'gallery_closed');
  const seat = await queries.galleries.lockViewerOf(tx, gallery.id, me.viewerId);
  if (seat === undefined) throw new CommandError('not_found', 'gallery');
  return { gallery, seat };
}

export const galleryPick = defineCommand({
  name: 'gallery.pick',
  summary: 'Mark a photograph as a favourite or not, or give it one to five stars.',
  input: z.strictObject({
    ref: refSchema,
    photo: photoRefSchema,
    favourite: z.boolean().optional(),
    stars: z.int().min(1).max(5).nullable().optional(),
  }),
  output: z.strictObject({ favourite: z.boolean(), stars: z.int().nullable() }),
  permission: 'galleries:read',
  effect: 'write',
  exposure: { portal: true },
  async handler(ctx, input) {
    const me = portalActorOf(ctx.actor);
    const { gallery, seat } = await pickable(ctx.tx, me, input.ref, ctx.now);
    // A selection that was sent stays as it was sent, until the studio reopens it.
    if (seat.submittedAt !== null) throw new CommandError('conflict', 'selection_sent');
    const photo = (await queries.galleries.photosOf(ctx.tx, gallery.id)).find(
      (each) => each.publicId === input.photo && each.status === 'ready',
    );
    if (photo === undefined) throw new CommandError('not_found', 'photo');
    const pick = await queries.galleries.setPick(
      ctx.tx,
      {
        studioId: ctx.studioId,
        galleryId: gallery.id,
        viewerId: me.viewerId,
        photoId: photo.id,
        ...(input.favourite === undefined ? {} : { favourite: input.favourite }),
        ...(input.stars === undefined ? {} : { stars: input.stars }),
      },
      ctx.now,
    );
    ctx.entity('gallery-pick', pick.id);
    return { favourite: pick.favourite, stars: pick.stars };
  },
});

export const gallerySubmitSelection = defineCommand({
  name: 'gallery.submit-selection',
  summary: 'Send the studio the photographs marked as favourites. They are fixed from then on.',
  input: z.strictObject({ ref: refSchema }),
  output: z.strictObject({ count: z.int() }),
  permission: 'galleries:read',
  effect: 'write',
  exposure: { portal: true },
  async handler(ctx, { ref }) {
    const me = portalActorOf(ctx.actor);
    const { gallery, seat } = await pickable(ctx.tx, me, ref, ctx.now);
    if (!gallery.selecting) throw new CommandError('conflict', 'no_selection');
    if (seat.submittedAt !== null) throw new CommandError('conflict', 'selection_sent');
    const photos = new Set(
      (await queries.galleries.photosOf(ctx.tx, gallery.id))
        .filter((photo) => photo.status === 'ready')
        .map((photo) => photo.id),
    );
    const count = (await queries.galleries.picksOf(ctx.tx, gallery.id, me.viewerId)).filter(
      (pick) => pick.favourite && photos.has(pick.photoId),
    ).length;
    const problem = selectionProblem(count, gallery.selectionMax);
    if (problem !== null) throw new CommandError('conflict', problem);
    await queries.galleries.setSubmitted(ctx.tx, seat.id, { at: ctx.now, count });
    await ctx.emit('gallery/selection.submitted', {
      studioId: ctx.studioId,
      galleryId: gallery.id,
      viewerId: me.viewerId,
      submissionId: uuidv7(ctx.now),
    });
    ctx.entity('gallery-viewer', seat.id);
    return { count };
  },
});

export const galleryInviteGuest = defineCommand({
  name: 'gallery.invite-guest',
  summary:
    'Let somebody else look at the gallery. Nobody is emailed: they sign in with their own address.',
  input: z.strictObject({ ref: refSchema, email: emailSchema }),
  output: z.strictObject({ added: z.literal(true) }),
  permission: 'galleries:read',
  effect: 'write',
  exposure: { portal: true },
  async handler(ctx, { ref, email }) {
    const me = portalActorOf(ctx.actor);
    const { gallery } = await viewersGallery(ctx.tx, me, ref);
    if (me.clientId === null || me.clientId !== gallery.clientId) {
      throw new CommandError('forbidden', 'only_the_client');
    }
    if (openness(gallery, ctx.now) !== 'open') throw new CommandError('conflict', 'gallery_closed');
    if ((await queries.galleries.countClientGuests(ctx.tx, gallery.id)) >= CLIENT_GUESTS_MAX) {
      throw new CommandError('conflict', 'too_many_guests');
    }
    const key = emailKey(email);
    if (key === null) throw new CommandError('invalid_input', 'email');
    const client = await queries.portal.clientWithAddress(ctx.tx, key);
    const viewer = await queries.portal.ensureViewer(ctx.tx, {
      studioId: ctx.studioId,
      email,
      emailKey: key,
      clientId: client?.id ?? null,
    });
    const existing = await queries.galleries.findViewerOf(ctx.tx, gallery.id, viewer.id);
    if (existing === undefined) {
      const added = await queries.galleries.addViewer(ctx.tx, {
        studioId: ctx.studioId,
        galleryId: gallery.id,
        viewerId: viewer.id,
        addedBy: 'client',
      });
      ctx.entity('gallery-viewer', added.id);
    }
    return { added: true as const };
  },
});
