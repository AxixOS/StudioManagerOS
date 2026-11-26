/**
 * The emails of the portal and of galleries (ADRs 0053, 0054), and the daily
 * gallery sweep. Each email is sent first and recorded after: the transport
 * sends a key once, so a retry after a failed record writes to nobody twice.
 *
 * A link's token is made here, from the link's id with the app's secret, and
 * only its hash is kept. A retried email carries the same link.
 */
import { commands, parseEvent } from '@studio/core';
import {
  ASKED_LINK_MINUTES,
  hashPortalToken,
  portalTokenFor,
  SENT_LINK_DAYS,
  signInPath,
} from '@studio/core/portal';
import { siteOrigin } from '@studio/core/site';
import { renderPortalLinkEmail, renderSelectionEmail } from '@studio/email';
import type { Container } from '../../container.ts';
import { emailLocale } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';

type Deps = Pick<Container, 'kernel' | 'env' | 'transport' | 'sender'>;

const dayOf = (day: string | null): Date | null =>
  day === null ? null : new Date(`${day}T00:00:00Z`);

export async function sendPortalLink(
  c: Deps,
  { studioId, linkId }: { studioId: string; linkId: string },
): Promise<'sent' | 'skipped' | 'nowhere_to_send'> {
  const jobs = asJobs(studioId);
  const mail = await runAsJobs(c.kernel.run(commands.portal.linkMail, { linkId }, jobs));
  // Used or out of time before the job ran: nobody is waiting for it.
  if (!mail.deliverable) return 'skipped';
  if (mail.studioHost === null) return 'nowhere_to_send';
  const token = portalTokenFor(c.env.AUTH_SECRET, linkId);
  await runAsJobs(
    c.kernel.run(commands.portal.keepLink, { linkId, tokenHash: hashPortalToken(token) }, jobs),
  );
  const rendered = await renderPortalLinkEmail({
    locale: emailLocale(mail.locale),
    kind: mail.kind,
    studioName: mail.studioName,
    url: `${siteOrigin(c.env.APP_URL, mail.studioHost)}${signInPath(token)}`,
    title: mail.gallery?.title ?? mail.paper?.title ?? null,
    lastDay: dayOf(mail.gallery?.lastDay ?? mail.paper?.lastDay ?? null),
    expiresIn: mail.kind === 'asked' ? { minutes: ASKED_LINK_MINUTES } : { days: SENT_LINK_DAYS },
  });
  await c.transport.send({
    template: `portal-${mail.kind}`,
    studioId,
    to: mail.to,
    from: c.sender,
    ...rendered,
    idempotencyKey: `portal-link:${linkId}`,
  });
  return 'sent';
}

export async function notifySelection(
  c: Deps,
  { studioId, galleryId, viewerId }: { studioId: string; galleryId: string; viewerId: string },
  submissionId: string,
): Promise<{ outcome: 'sent' | 'skipped'; recipients?: number }> {
  const notice = await runAsJobs(
    c.kernel.run(commands.gallery.selectionNotice, { galleryId, viewerId }, asJobs(studioId)),
  );
  if (!notice.deliverable || notice.submittedAt === null) return { outcome: 'skipped' };
  const rendered = await renderSelectionEmail({
    locale: notice.locale,
    url: `${c.env.APP_URL}/studio/${notice.studioSlug}/galleries/${galleryId}`,
    studioName: notice.studioName,
    galleryTitle: notice.galleryTitle,
    viewerEmail: notice.viewerEmail,
    count: notice.count,
  });
  for (const to of notice.to) {
    await c.transport.send({
      template: 'gallery-selection',
      studioId,
      to,
      from: c.sender,
      ...rendered,
      // One email per sending of a selection: one reopened and sent again is a new one.
      idempotencyKey: `gallery:${galleryId}:selection:${submissionId}:${to}`,
    });
  }
  return { outcome: 'sent', recipients: notice.to.length };
}

/** A link was recorded: make it and email it. */
export const portalLinkSend = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'portal.link.send',
      name: 'Email a link into a studio’s portal',
      triggers: [{ event: 'portal/link.created' }],
      retries: 3,
      idempotency: 'event.data.linkId',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    ({ event }) => sendPortalLink(c, parseEvent('portal/link.created', event.data)),
  );

/** A viewer sent their selection: tell the owners. */
export const gallerySelectionNotify = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'gallery.selection.notify',
      name: 'Tell the studio about a selection from a gallery',
      triggers: [{ event: 'gallery/selection.submitted' }],
      retries: 3,
      idempotency: 'event.data.submissionId',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    ({ event }) => {
      const data = parseEvent('gallery/selection.submitted', event.data);
      return notifySelection(c, data, data.submissionId);
    },
  );
