/**
 * The jobs app's side of a portal link (ADR 0053): what its email needs, and
 * keeping the hash of the token it made. The token itself is made in the job
 * from the link's id and never reaches a command or the job queue.
 */
import { PORTAL_LINK_KINDS, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { lastOpenDay } from '../../galleries/domain/galleries.ts';
import { linkState, PORTAL_TOKEN } from '../domain/portal.ts';

const GALLERY_LANDING = /^\/_portal\/g\/([a-f0-9]{32})$/;
const CONTRACT_LANDING = /^\/_portal\/c\/([a-f0-9]{32})$/;
const QUESTIONNAIRE_LANDING = /^\/_portal\/q\/([a-f0-9]{32})$/;

export const portalLinkMail = defineCommand({
  name: 'portal.link-mail',
  summary: 'Load what the email with a portal link says.',
  input: z.strictObject({ linkId: z.uuid() }),
  output: z.strictObject({
    /** Used or out of time already: nobody is waiting for it any more. */
    deliverable: z.boolean(),
    kind: z.enum(PORTAL_LINK_KINDS),
    to: z.string(),
    locale: z.string(),
    studioName: z.string(),
    studioHost: z.string().nullable(),
    expiresAt: z.iso.datetime(),
    gallery: z
      /** Its title, and its last open day on the studio's clock. */
      .strictObject({ title: z.string(), lastDay: z.iso.date().nullable() })
      .nullable(),
    /** The contract to sign or the questions to answer, and its last open day (ADR 0058). */
    paper: z.strictObject({ title: z.string(), lastDay: z.iso.date() }).nullable(),
  }),
  permission: 'portal:deliver',
  effect: 'read',
  async handler(ctx, { linkId }) {
    const link = await queries.portal.findLink(ctx.tx, linkId);
    if (link === undefined) throw new CommandError('not_found', 'link');
    const viewer = await queries.portal.findViewer(ctx.tx, link.viewerId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (viewer === undefined || studio === undefined) throw new CommandError('not_found', 'viewer');
    const ref = GALLERY_LANDING.exec(link.landing)?.[1];
    const gallery =
      ref === undefined ? undefined : await queries.galleries.findGalleryByRef(ctx.tx, ref);
    ctx.entity('portal-link', link.id);
    const contractRef = CONTRACT_LANDING.exec(link.landing)?.[1];
    const requestRef = QUESTIONNAIRE_LANDING.exec(link.landing)?.[1];
    const contract =
      contractRef === undefined
        ? undefined
        : await queries.contracts.findContractByRef(ctx.tx, contractRef);
    const request =
      requestRef === undefined
        ? undefined
        : await queries.questionnaires.findRequestByRef(ctx.tx, requestRef);
    const paperTitle = contract?.title ?? request?.title;
    const paperUntil = contract?.openUntil ?? request?.openUntil ?? null;
    return {
      deliverable: linkState(link, ctx.now) === 'open',
      kind: link.kind,
      to: viewer.email,
      locale: link.locale,
      studioName: studio.name,
      studioHost: (await queries.site.findPrimaryHost(ctx.tx)) ?? null,
      expiresAt: link.expiresAt.toISOString(),
      gallery:
        gallery === undefined
          ? null
          : {
              title: gallery.title,
              lastDay:
                gallery.openUntil === null ? null : lastOpenDay(gallery.openUntil, studio.timeZone),
            },
      paper:
        paperTitle === undefined || paperUntil === null
          ? null
          : { title: paperTitle, lastDay: lastOpenDay(paperUntil, studio.timeZone) },
    };
  },
});

export const portalKeepLink = defineCommand({
  name: 'portal.keep-link',
  summary: 'Keep the hash of a portal link’s token as its email leaves.',
  input: z.strictObject({ linkId: z.uuid(), tokenHash: z.string().regex(PORTAL_TOKEN) }),
  output: z.strictObject({ kept: z.boolean() }),
  permission: 'portal:deliver',
  effect: 'write',
  async handler(ctx, { linkId, tokenHash }) {
    ctx.entity('portal-link', linkId);
    return { kept: await queries.portal.keepLinkToken(ctx.tx, linkId, tokenHash, ctx.now) };
  },
});
