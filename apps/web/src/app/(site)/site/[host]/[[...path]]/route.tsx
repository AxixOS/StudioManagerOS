/**
 * Every address of a studio's public site, answered with one plain document
 * (ADR 0041). It is reached only through the proxy, which rewrites a studio's
 * host to this route.
 *
 * The framework's own pages send the framework's client code along with every
 * page, and a public page has nothing for it to do: nothing on it is
 * interactive but a video's play link, which brings its own few lines. On a
 * phone that code was the longest task of every public page. So this route
 * answers with the page itself: the one renderer, drawn once on the server,
 * with its stylesheet and the studio's look inside it.
 */
import type { ReactElement } from 'react';
import { getTranslations } from 'next-intl/server';
import { DOCUMENT_CSS, StudioDocument } from '@studio/documents';
import {
  FORM_FIELDS,
  ManageBooking,
  NoInvoice,
  PaidInvoice,
  SiteDocument,
  siteTranslator,
  VoucherOrderPage,
  type VoucherShopContext,
  type BookingContext,
  type FormContext,
} from '@studio/site-blocks';
import {
  BOOKED_PARAM,
  bookingContextFor,
  handInBooking,
  handInManage,
  isManageDone,
  managedBooking,
  manageTokenOf,
} from '@/features/booking/site-booking.ts';
import { formContextFor, handInForm, SENT_PARAM } from '@/features/leads/site-form.ts';
import { invoiceTokenOf, invoiceView, payInvoice } from '@/features/payments/site-invoice.ts';
import {
  handInVoucher,
  voucherOrderView,
  voucherRefOf,
  voucherShopContextFor,
} from '@/features/vouchers/site-shop.ts';
import {
  addressOf,
  loadSite,
  mediaUrl,
  siteIsIndexable,
  siteVisitor,
} from '@/features/site/load.ts';
import {
  isPortalAddress,
  portalGet,
  portalPost,
  type PortalAnswer,
} from '@/features/portal/site-portal.tsx';
import { PREVIEW_PARAM } from '@/features/site/preview.ts';
import { SITE_CSS } from '@/features/site/site-css.generated.ts';

// A page is read on every request, so publishing and taking offline show at once.
export const dynamic = 'force-dynamic';

/** A whole document as text. */
async function html(document: ReactElement, status: number): Promise<Response> {
  // Loaded here and not at the top: the framework refuses a server renderer imported into
  // its own module graph, because there it would draw its pages a second way. This route
  // draws no page of the framework's; it is the one place a document is made from
  // components (a repository test holds it to that).
  const { renderToStaticMarkup } = await import('react-dom/server');
  return new Response(`<!doctype html>${renderToStaticMarkup(document)}`, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // As before: a preview cookie can change the answer, so nothing keeps a copy.
      'cache-control': 'no-store',
    },
  });
}

/** A portal redirect, with the session cookie it sets or ends. */
const redirectWith = (answer: Extract<PortalAnswer, { kind: 'redirect' }>): Response =>
  new Response(null, {
    status: 303,
    headers: {
      location: answer.location,
      'cache-control': 'no-store',
      ...(answer.cookie === undefined ? {} : { 'set-cookie': answer.cookie }),
    },
  });

/** What a posted form gave back to draw with the page: what was typed, and what is wrong. */
interface HandedBack {
  /** What the portal answered a press with, when that is a page (ADR 0053). */
  portal?: PortalAnswer;
  form?: NonNullable<FormContext['returned']>;
  booking?: NonNullable<BookingContext['refused']>;
  vouchers?: NonNullable<VoucherShopContext['returned']>;
}

/** Draws an address of a site, or a client's link to a booking (ADR 0047). */
async function draw(
  request: Request,
  host: string,
  address: string,
  back: HandedBack = {},
): Promise<Response> {
  const load = await loadSite(host, address);

  if (load.kind === 'elsewhere') {
    // A studio's second host: everything lives on its main host.
    return Response.redirect(`${load.origin}${address}`, 308);
  }

  const t = await getTranslations();
  if (load.kind === 'unknown') {
    // No studio answers on this host.
    return html(
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex" />
          <title>{t('site.noSite.heading')}</title>
        </head>
        <body style={{ fontFamily: 'system-ui, sans-serif', padding: '4rem 1.5rem' }}>
          <main style={{ maxWidth: '32rem', margin: '0 auto', textAlign: 'center' }}>
            <h1>{t('site.noSite.heading')}</h1>
            <p>{t('site.noSite.body')}</p>
          </main>
        </body>
      </html>,
      404,
    );
  }

  const { site, page } = load.view;
  const url = new URL(request.url);
  const visitor = await siteVisitor(host);
  const shared = {
    origin: load.origin,
    site,
    mediaUrl: mediaUrl(),
    css: SITE_CSS,
    indexable: siteIsIndexable(),
  };

  // The client portal (ADR 0053): its own pages, in the studio's frame, never in a search engine.
  if (isPortalAddress(address) && visitor.kind === 'site') {
    const answer =
      back.portal ??
      (await portalGet(request, address, {
        visitor: visitor.visitor,
        origin: visitor.origin,
        studioName: site.name,
        locale: site.locale === 'de' ? 'de' : 'en',
      }));
    if (answer.kind === 'redirect') return redirectWith(answer);
    return html(
      <SiteDocument
        {...shared}
        indexable={false}
        page={null}
        content={{
          title: answer.title,
          node: answer.node,
          ...(answer.refresh === undefined
            ? {}
            : { refreshSeconds: answer.refresh.seconds, refreshTo: answer.refresh.to }),
        }}
      />,
      answer.status,
    );
  }

  // A client's own link to a booking: a page of the platform's, in the studio's frame.
  const token = manageTokenOf(address);
  if (token !== undefined && visitor.kind === 'site') {
    const day = url.searchParams.get('day');
    const done = url.searchParams.get('done');
    const booking = await managedBooking(token, day, visitor.visitor);
    const st = siteTranslator(site.locale);
    return html(
      <SiteDocument
        {...shared}
        page={null}
        content={{
          title: st('manage.title'),
          node: (
            <ManageBooking
              booking={booking}
              action={address}
              {...(day === null ? {} : { day })}
              asking={url.searchParams.get('cancel') === 'ask'}
              {...(isManageDone(done) ? { done } : {})}
              locale={site.locale}
              t={st}
            />
          ),
        }}
      />,
      booking === undefined ? 404 : 200,
    );
  }

  // A client's own link to an invoice (ADR 0051): read it, pay it, wait for Stripe.
  const invoiceToken = invoiceTokenOf(address);
  if (invoiceToken !== undefined && visitor.kind === 'site') {
    const view = await invoiceView(url, invoiceToken, visitor.visitor);
    if (view.kind === 'away') return Response.redirect(view.url, 303);
    const st = siteTranslator(site.locale);
    return html(
      <SiteDocument
        {...shared}
        page={null}
        content={{
          title: st('invoice.title'),
          node:
            view.kind === 'none' ? (
              <NoInvoice t={st} />
            ) : (
              <PaidInvoice
                state={view.state}
                number={view.number}
                balance={view.balance}
                payable={view.payable}
                action={address}
                document={
                  <>
                    {/* The one stylesheet of documents, fixed: nothing a studio typed. */}
                    <style dangerouslySetInnerHTML={{ __html: DOCUMENT_CSS }} />
                    <StudioDocument snapshot={view.snapshot} titleLevel={2} />
                  </>
                }
                t={st}
              />
            ),
          ...(view.kind === 'invoice' && view.refresh !== undefined
            ? { refreshSeconds: view.refresh, refreshTo: `${address}${url.search}` }
            : {}),
        }}
      />,
      view.kind === 'none' ? 404 : 200,
    );
  }

  // A voucher buyer's own page (ADR 0052): on to Stripe, waiting, or paid.
  const voucherRef = voucherRefOf(address);
  if (voucherRef !== undefined && visitor.kind === 'site') {
    const view = await voucherOrderView(url, voucherRef, visitor.visitor);
    if (view.kind === 'away') return Response.redirect(view.url, 303);
    const st = siteTranslator(site.locale);
    return html(
      <SiteDocument
        {...shared}
        page={null}
        content={{
          title: st('vouchers.title'),
          node: (
            <VoucherOrderPage
              state={view.state}
              productName={view.productName}
              giftDay={
                view.sendOn === null
                  ? null
                  : new Intl.DateTimeFormat(site.locale, {
                      dateStyle: 'long',
                      timeZone: 'UTC',
                    }).format(new Date(`${view.sendOn}T00:00:00Z`))
              }
              shopPath={null}
              t={st}
            />
          ),
          ...(view.refresh === undefined
            ? {}
            : { refreshSeconds: view.refresh, refreshTo: `${address}${url.search}` }),
        }}
      />,
      view.state === 'none' ? 404 : 200,
    );
  }

  // A preview shows forms but sends none: nobody's draft should collect enquiries or bookings.
  const forms = load.preview
    ? undefined
    : {
        ...formContextFor(url, address, new Date()),
        ...(back.form === undefined ? {} : { returned: back.form }),
      };
  const booking =
    forms === undefined || page === null || visitor.kind !== 'site'
      ? undefined
      : await bookingContextFor(url, forms, page.blocks, visitor.visitor, {
          refused: back.booking,
          termsPath: site.terms,
        });
  const vouchers =
    forms === undefined || page === null || visitor.kind !== 'site'
      ? undefined
      : await voucherShopContextFor(url, forms, page.blocks, visitor.visitor, back.vouchers);
  return html(
    <SiteDocument
      {...shared}
      page={page}
      {...(forms === undefined ? {} : { forms })}
      {...(booking === undefined ? {} : { booking })}
      {...(vouchers === undefined ? {} : { vouchers })}
      {...(load.preview
        ? {
            preview: {
              label: t('site.preview.label'),
              banner: t('site.preview.banner'),
              leave: t('site.preview.leave'),
              leaveHref: `?${PREVIEW_PARAM}=off`,
            },
          }
        : {})}
    />,
    // A real 404 status, with the page drawn in the studio's own frame. A form handed back is a
    // 422, and a booking whose time was taken meanwhile a 409.
    page === null
      ? 404
      : back.booking?.taken === true
        ? 409
        : back.form !== undefined || back.booking !== undefined || back.vouchers !== undefined
          ? 422
          : 200,
  );
}

export async function GET(
  request: Request,
  { params }: RouteContext<'/site/[host]/[[...path]]'>,
): Promise<Response> {
  const { host, path } = await params;
  return draw(request, host, addressOf(path));
}

/**
 * A form on a page, handed in (ADR 0045), a booking (ADR 0047), a client's
 * cancel or move by their link, or a client pressing "Pay" on their invoice
 * (ADR 0051), or a voucher ordered in a shop (ADR 0052). The answer goes back to the page: with the
 * thank-you, or with what was typed and what is wrong.
 */
export async function POST(
  request: Request,
  { params }: RouteContext<'/site/[host]/[[...path]]'>,
): Promise<Response> {
  const { host, path } = await params;
  const address = addressOf(path);
  const back = (query: string, anchor: string): Response =>
    new Response(null, { status: 303, headers: { location: `${address}${query}${anchor}` } });

  const visitor = await siteVisitor(host);
  if (visitor.kind !== 'site') return back('', '');
  const data = await request.formData().catch(() => undefined);
  if (data === undefined) return back('', '');

  if (isPortalAddress(address)) {
    const load = await loadSite(host, address);
    if (load.kind !== 'site') return back('', '');
    const answer = await portalPost(request, data, address, {
      visitor: visitor.visitor,
      origin: visitor.origin,
      studioName: load.view.site.name,
      locale: load.view.site.locale === 'de' ? 'de' : 'en',
    });
    return answer.kind === 'redirect'
      ? redirectWith(answer)
      : draw(request, host, address, { portal: answer });
  }

  const invoiceToken = invoiceTokenOf(address);
  if (invoiceToken !== undefined) {
    if (invoiceToken === '') return back('', '');
    const next = await payInvoice(invoiceToken, visitor.origin, visitor.visitor);
    return new Response(null, { status: 303, headers: { location: next } });
  }

  const token = manageTokenOf(address);
  if (token !== undefined) {
    if (token === '') return back('', '');
    return back(`?done=${await handInManage(data, token, visitor.visitor)}`, '');
  }

  const load = await loadSite(host, address);
  if (load.kind !== 'site' || load.view.page === null || load.preview) return back('', '');
  const blockId = data.get(FORM_FIELDS.block);
  const block = load.view.page.blocks.find((each) => each.id === blockId);
  if (block?.type === 'booking') {
    const answer = await handInBooking(request, data, address, block, visitor.visitor);
    return answer.kind === 'booked'
      ? back(`?${BOOKED_PARAM}=${answer.block}`, `#${answer.block}`)
      : draw(request, host, address, { booking: answer.refused });
  }
  if (block?.type === 'voucher-shop') {
    const order = await handInVoucher(
      data,
      block,
      visitor.visitor,
      visitor.origin,
      address,
      load.view.page.locale === 'de' ? 'de' : 'en',
    );
    return order.kind === 'ordered'
      ? new Response(null, { status: 303, headers: { location: order.location } })
      : draw(request, host, address, { vouchers: order.returned });
  }
  const answer = await handInForm(request, data, address, load.view.page.blocks, visitor.visitor);
  switch (answer.kind) {
    case 'sent':
      return back(`?${SENT_PARAM}=${answer.block}`, `#${answer.block}`);
    case 'returned':
      return draw(request, host, address, { form: answer.returned });
    case 'ignored':
      return back('', '');
  }
}
