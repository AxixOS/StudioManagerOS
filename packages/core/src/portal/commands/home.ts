/**
 * The portal's front page for a signed-in viewer (ADR 0053): the galleries
 * sent to them, and, for a client, their issued documents and their bookings.
 * A portal DTO: no notes, no ids beyond a gallery's public reference.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { defineCommand } from '../../kernel/index.ts';
import { openness } from '../../galleries/domain/galleries.ts';
import { portalActorOf } from './sign-in.ts';

export const portalHomeDto = z.strictObject({
  email: z.string(),
  /** The studio's clock, for the times of bookings. */
  timeZone: z.string(),
  isClient: z.boolean(),
  galleries: z.array(
    z.strictObject({
      ref: z.string(),
      title: z.string(),
      open: z.boolean(),
      openUntil: z.iso.datetime().nullable(),
      photoCount: z.int(),
    }),
  ),
  documents: z.array(
    z.strictObject({
      kind: z.enum(['invoice', 'quote', 'credit_note']),
      number: z.string(),
      issueDate: z.iso.date(),
      dueDate: z.iso.date().nullable(),
      validUntil: z.iso.date().nullable(),
      grossMinor: z.int(),
      currency: z.string(),
      /** What is still to pay of an invoice; 0 for anything else. */
      openMinor: z.int(),
    }),
  ),
  /** The viewer's paid print orders (ADR 0055), newest first. */
  prints: z.array(
    z.strictObject({
      order: z.uuid(),
      name: z.string(),
      sizeLabel: z.string(),
      quantity: z.int(),
      status: z.string(),
      totalMinor: z.int(),
      currency: z.string(),
    }),
  ),
  bookings: z.array(
    z.strictObject({
      title: z.string(),
      startsAt: z.iso.datetime(),
      endsAt: z.iso.datetime(),
      cancelled: z.boolean(),
    }),
  ),
  /** The client's contracts and questionnaires (ADR 0058), by their public reference. */
  contracts: z.array(
    z.strictObject({
      ref: z.string(),
      title: z.string(),
      /** Waiting for the client's signature, signed by them, both signatures, or neither any more. */
      state: z.enum(['to-sign', 'signed', 'executed', 'declined', 'closed']),
      openUntil: z.iso.datetime().nullable(),
    }),
  ),
  questionnaires: z.array(
    z.strictObject({
      ref: z.string(),
      title: z.string(),
      state: z.enum(['to-answer', 'answered', 'closed']),
      openUntil: z.iso.datetime(),
    }),
  ),
});

export const portalHome = defineCommand({
  name: 'portal.home',
  summary: 'What the portal’s front page shows the signed-in viewer.',
  input: z.strictObject({}),
  output: portalHomeDto,
  permission: 'clients:read',
  effect: 'read',
  exposure: { portal: true },
  async handler(ctx) {
    const me = portalActorOf(ctx.actor);
    const viewer = await queries.portal.findViewer(ctx.tx, me.viewerId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const galleries = [];
    for (const gallery of await queries.galleries.galleriesOfViewer(ctx.tx, me.viewerId)) {
      const photos = await queries.galleries.photosOf(ctx.tx, gallery.id);
      galleries.push({
        ref: gallery.ref,
        title: gallery.title,
        open: openness(gallery, ctx.now) === 'open',
        openUntil: gallery.openUntil?.toISOString() ?? null,
        photoCount: photos.filter((photo) => photo.status === 'ready').length,
      });
    }
    const documents =
      me.clientId === null ? [] : await queries.portal.documentsOfClient(ctx.tx, me.clientId);
    const bookings =
      me.clientId === null ? [] : await queries.portal.bookingsOfClient(ctx.tx, me.clientId);
    const contracts =
      me.clientId === null
        ? []
        : await queries.contracts.sentContractsOfClient(ctx.tx, me.clientId);
    const requests =
      me.clientId === null
        ? []
        : await queries.questionnaires.requestsOfClient(ctx.tx, me.clientId);
    return {
      contracts: contracts.map((contract) => ({
        ref: contract.ref,
        title: contract.title,
        state:
          contract.status === 'sent'
            ? contract.openUntil !== null && contract.openUntil > ctx.now
              ? ('to-sign' as const)
              : ('closed' as const)
            : contract.status === 'signed' ||
                contract.status === 'executed' ||
                contract.status === 'declined'
              ? contract.status
              : ('closed' as const),
        openUntil: contract.openUntil?.toISOString() ?? null,
      })),
      questionnaires: requests.map((request) => ({
        ref: request.ref,
        title: request.title,
        state:
          request.answeredAt !== null
            ? ('answered' as const)
            : request.openUntil > ctx.now
              ? ('to-answer' as const)
              : ('closed' as const),
        openUntil: request.openUntil.toISOString(),
      })),
      email: viewer?.email ?? '',
      timeZone: studio?.timeZone ?? 'UTC',
      isClient: me.clientId !== null,
      galleries,
      documents: documents.flatMap((document) =>
        document.number === null || document.issueDate === null
          ? []
          : [
              {
                kind: document.kind as 'invoice' | 'quote' | 'credit_note',
                number: document.number,
                issueDate: document.issueDate,
                dueDate: document.dueDate,
                validUntil: document.validUntil,
                grossMinor: document.grossMinor,
                currency: document.currency,
                openMinor:
                  document.kind === 'invoice'
                    ? Math.max(0, document.grossMinor - document.paidMinor - document.creditedMinor)
                    : 0,
              },
            ],
      ),
      prints: (await queries.prints.ordersOfViewer(ctx.tx, me.viewerId)).map((order) => ({
        order: order.id,
        name: order.name,
        sizeLabel: order.sizeLabel,
        quantity: order.quantity,
        status: order.status,
        totalMinor: order.totalMinor,
        currency: order.currency,
      })),
      bookings: bookings.map((booking) => ({
        title: booking.title,
        startsAt: booking.startsAt.toISOString(),
        endsAt: booking.endsAt.toISOString(),
        cancelled: booking.status === 'cancelled',
      })),
    };
  },
});
