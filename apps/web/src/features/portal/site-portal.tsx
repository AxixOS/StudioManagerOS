/**
 * The client portal on a studio's site (ADR 0053). The site's one route hands
 * every address under `/_portal` here, and draws what comes back in the
 * studio's frame. A session is found by the hash of its cookie through the
 * command layer; the portal actor is built from what it answers and from
 * nothing the request names. Every press is a form, and the answer to one is
 * a redirect back, so a reload sends nothing twice.
 */
import { commands } from '@studio/core';
import { isCommandError, type PortalActor } from '@studio/core/kernel';
import { formatMoney } from '@studio/core/money';
import {
  contractPath,
  galleryPath,
  PORTAL_PREFIX,
  questionnairePath,
  sessionCookieName,
  SESSION_DAYS,
} from '@studio/core/portal';
import { PortalHome, PortalLinkPage, PortalSignIn, siteTranslator } from '@studio/site-blocks';
import { getKernel } from '@/server/kernel.ts';
import { back, field, page, type PortalAnswer, type PortalContext } from './portal-answer.tsx';
import { galleryGet, galleryPost } from './site-portal-gallery.tsx';
import { paperworkGet, paperworkPost } from './site-portal-paperwork.tsx';
import { unsubscribe, unsubscribePage, unsubscribeTokenOf } from './site-portal-unsubscribe.tsx';
import { printMoney, printOrderOf, printOrderPage, PRINTS_PREFIX } from './site-portal-prints.tsx';

export type { PortalAnswer, PortalContext } from './portal-answer.tsx';

export const isPortalAddress = (address: string): boolean =>
  address === PORTAL_PREFIX || address.startsWith(`${PORTAL_PREFIX}/`);

const LINK = /^\/_portal\/in\/([A-Za-z0-9_-]{1,100})$/;
const secureOf = (ctx: PortalContext): boolean => ctx.origin.startsWith('https:');

/** The session cookie's token, if the request carries one. */
function cookieToken(request: Request, ctx: PortalContext): string | undefined {
  const name = sessionCookieName(secureOf(ctx));
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return undefined;
}

/** The cookie that holds a session, or that ends one when `token` is `null`. */
function sessionCookie(ctx: PortalContext, token: string | null): string {
  const secure = secureOf(ctx);
  return [
    `${sessionCookieName(secure)}=${token ?? ''}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${token === null ? 0 : SESSION_DAYS * 86_400}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

/** The signed-in viewer of this studio's portal, or `null`. */
export async function portalActor(
  request: Request,
  ctx: PortalContext,
): Promise<{ actor: PortalActor; email: string } | null> {
  const token = cookieToken(request, ctx);
  if (token === undefined) return null;
  const found = await getKernel().run(commands.portal.session, { token }, ctx.visitor);
  if (found.status !== 'done' || found.output === null) return null;
  return {
    actor: {
      kind: 'client',
      door: 'portal',
      studioId: ctx.visitor.studioId,
      viewerId: found.output.viewerId,
      clientId: found.output.clientId,
    },
    email: found.output.email,
  };
}

async function home(ctx: PortalContext, actor: PortalActor): Promise<PortalAnswer> {
  const t = siteTranslator(ctx.locale);
  const result = await getKernel().run(commands.portal.home, {}, actor);
  if (result.status !== 'done') throw new Error('Reading the portal must not need approval.');
  const view = result.output;
  const tag = ctx.locale === 'de' ? 'de-AT' : 'en-GB';
  const day = (iso: string) =>
    new Intl.DateTimeFormat(ctx.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(`${iso.slice(0, 10)}T00:00:00Z`),
    );
  return page(
    ctx.studioName,
    <PortalHome
      studioName={ctx.studioName}
      action={PORTAL_PREFIX}
      view={{
        email: view.email,
        galleries: view.galleries.map((gallery) => ({
          href: galleryPath(gallery.ref),
          title: gallery.title,
          open: gallery.open,
          until: gallery.openUntil === null ? null : day(gallery.openUntil),
          photos: gallery.photoCount,
        })),
        documents: view.documents.map((document) => ({
          kind: document.kind,
          number: document.number,
          date: day(document.issueDate),
          amount: formatMoney(document.grossMinor, document.currency, tag, { cents: 'always' }),
          open:
            document.openMinor > 0
              ? formatMoney(document.openMinor, document.currency, tag, { cents: 'always' })
              : null,
        })),
        bookings: view.bookings.map((booking) => ({
          title: booking.title,
          when: new Intl.DateTimeFormat(ctx.locale, {
            dateStyle: 'long',
            timeStyle: 'short',
            timeZone: view.timeZone,
          }).format(new Date(booking.startsAt)),
          cancelled: booking.cancelled,
        })),
        papers: [
          ...view.contracts.map((contract) => ({
            href: contractPath(contract.ref),
            kind: 'contract' as const,
            title: contract.title,
            state: contract.state,
            day: contract.openUntil === null ? '' : day(contract.openUntil),
          })),
          ...view.questionnaires.map((request) => ({
            href: questionnairePath(request.ref),
            kind: 'questionnaire' as const,
            title: request.title,
            state: request.state,
            day: day(request.openUntil),
          })),
        ],
        prints: view.prints.map((print) => ({
          href: `${PRINTS_PREFIX}${print.order}`,
          what: `${String(print.quantity)} × ${print.name} ${print.sizeLabel}`,
          total: printMoney(print.totalMinor, print.currency, ctx.locale),
          state: t(
            `portal.printOrder.${print.status === 'shipped' ? 'shipped' : print.status === 'accepted' ? 'accepted' : print.status === 'rejected' || print.status === 'cancelled' || print.status === 'failed' ? 'problem' : 'placed'}`,
          ),
        })),
      }}
      t={t}
    />,
  );
}

const signIn = (ctx: PortalContext, state: { sent: boolean; invalid: boolean; email: string }) =>
  page(
    siteTranslator(ctx.locale)('portal.signIn.title'),
    <PortalSignIn
      studioName={ctx.studioName}
      action={PORTAL_PREFIX}
      {...state}
      t={siteTranslator(ctx.locale)}
    />,
    state.invalid ? 422 : 200,
  );

export async function portalGet(
  request: Request,
  address: string,
  ctx: PortalContext,
): Promise<PortalAnswer> {
  const url = new URL(request.url);
  const link = LINK.exec(address)?.[1];
  if (link !== undefined) {
    const opened = await getKernel().run(commands.portal.openLink, { token: link }, ctx.visitor);
    const state = opened.status === 'done' ? opened.output.state : 'none';
    return page(
      siteTranslator(ctx.locale)('portal.link.title', { studio: ctx.studioName }),
      <PortalLinkPage
        studioName={ctx.studioName}
        state={state}
        action={address}
        askPath={PORTAL_PREFIX}
        t={siteTranslator(ctx.locale)}
      />,
      state === 'none' ? 404 : 200,
    );
  }

  // The link in a marketing email: one button, no sign-in (ADR 0059).
  if (unsubscribeTokenOf(address) !== undefined) return unsubscribePage(address, ctx, false);

  const me = await portalActor(request, ctx);
  if (address === PORTAL_PREFIX) {
    if (me !== null) return home(ctx, me.actor);
    return signIn(ctx, { sent: url.searchParams.get('sent') === '1', invalid: false, email: '' });
  }
  // Anything further in needs a signed-in viewer: the way in is the front page.
  if (me === null) return back(PORTAL_PREFIX);
  const printOrder = printOrderOf(address);
  if (printOrder !== undefined) return printOrderPage(url, printOrder, ctx, me.actor);
  const paper = await paperworkGet(address, ctx, me.actor);
  if (paper !== undefined) return paper;
  return galleryGet(url, address, ctx, me.actor);
}

export async function portalPost(
  request: Request,
  /** The form, as the site's route read it: a request's body can be read once. */
  data: FormData,
  address: string,
  ctx: PortalContext,
): Promise<PortalAnswer> {
  // A form of this site posts from this site. Anything else changes nothing.
  const origin = request.headers.get('origin');
  if (origin !== null && origin !== ctx.origin) return back(address);
  // The page's button, or a mail client's one-click unsubscribe (RFC 8058), which names no button.
  const unsubscribing = unsubscribeTokenOf(address);
  if (
    unsubscribing !== undefined &&
    (data.get('do') === 'unsubscribe' || data.get('List-Unsubscribe') === 'One-Click')
  ) {
    return unsubscribe(unsubscribing, address, ctx);
  }
  const what = data.get('do');
  if (typeof what !== 'string') return back(address);
  const kernel = getKernel();

  const link = LINK.exec(address)?.[1];
  if (link !== undefined && what === 'sign-in') {
    const signed = await kernel.run(commands.portal.signIn, { token: link }, ctx.visitor);
    if (signed.status === 'done' && signed.output.status === 'signed-in') {
      return back(signed.output.landing, sessionCookie(ctx, signed.output.sessionToken));
    }
    return back(address);
  }

  if (address === PORTAL_PREFIX && what === 'ask') {
    const email = field(data, 'email').slice(0, 320);
    try {
      await kernel.run(commands.portal.requestLink, { email, locale: ctx.locale }, ctx.visitor);
    } catch (error) {
      // An address that is not one is said so, with what was typed kept.
      if (isCommandError(error) && error.code === 'invalid_input') {
        return signIn(ctx, { sent: false, invalid: true, email });
      }
      throw error;
    }
    return back(`${PORTAL_PREFIX}?sent=1`);
  }

  if (address === PORTAL_PREFIX && what === 'sign-out') {
    const token = cookieToken(request, ctx);
    if (token !== undefined) await kernel.run(commands.portal.signOut, { token }, ctx.visitor);
    return back(PORTAL_PREFIX, sessionCookie(ctx, null));
  }

  const me = await portalActor(request, ctx);
  if (me === null) return back(PORTAL_PREFIX);
  const paper = await paperworkPost(request, address, what, data, ctx, me.actor);
  if (paper !== undefined) return paper;
  return galleryPost(address, what, data, ctx, me.actor);
}
