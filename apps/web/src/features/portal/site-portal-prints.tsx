/**
 * Prints in the portal (ADR 0055): the page that orders a print of a gallery
 * photograph, the press that orders it, and the order's own page, which sends
 * the client on to Stripe, waits for the payment by reloading itself, and then
 * says where the prints are. The commands decide; this writes the amounts out.
 */
import { commands } from '@studio/core';
import { seal } from '@studio/core/booking';
import { gallerySizeKey, gallerySizesFor, type GallerySize } from '@studio/core/galleries';
import { isCommandError, type PortalActor } from '@studio/core/kernel';
import { formatMoney } from '@studio/core/money';
import { galleryPath, photoPath } from '@studio/core/portal';
import {
  PortalPrintForm,
  PortalPrintOrder,
  PRINT_FIELDS,
  siteTranslator,
  type PrintFormView,
  type PrintOrderState,
} from '@studio/site-blocks';
import { getEnv } from '@studio/config/env';
import { getKernel } from '@/server/kernel.ts';
import { getStorage } from '@/server/storage.ts';
import { back, field, page, type PortalAnswer, type PortalContext } from './portal-answer.tsx';

/** What the site seals the client's way back in with. Only the jobs app opens it. */
const RETURN_PURPOSE = 'checkout-return';
export const PRINTS_PREFIX = '/_portal/prints/';
const ORDER = /^\/_portal\/prints\/([0-9a-f-]{36})$/;

export const printMoney = (minor: number, currency: string, locale: 'de' | 'en') =>
  formatMoney(minor, currency, locale === 'de' ? 'de-AT' : 'en-US', { cents: 'always' });

export const printOrderOf = (address: string): string | undefined => ORDER.exec(address)?.[1];

async function photoOf(ref: string, photo: string, actor: PortalActor) {
  const result = await getKernel().run(commands.gallery.portalView, { ref }, actor);
  if (result.status !== 'done') throw new Error('Reading a gallery must not need approval.');
  return {
    gallery: result.output,
    photo: result.output.photos.find((each) => each.photo === photo),
  };
}

/** The print order form of one photograph, with what was typed and what is wrong when it comes back. */
export async function printFormPage(
  ref: string,
  photo: string,
  ctx: PortalContext,
  actor: PortalActor,
  returned?: Pick<PrintFormView, 'values' | 'problems'>,
): Promise<PortalAnswer> {
  const t = siteTranslator(ctx.locale);
  const { gallery, photo: shown } = await photoOf(ref, photo, actor);
  if (shown === undefined) return back(galleryPath(ref));
  const shop = await getKernel().run(commands.print.shop, { ref }, actor);
  if (shop.status !== 'done') throw new Error('Reading the shop must not need approval.');
  const kind = gallery.watermark ? 'proof' : 'show';
  const size = gallerySizesFor(shown.width).find(
    (each): each is Extract<GallerySize, { kind: 'show' | 'proof' }> => each.kind === kind,
  );
  const src =
    size === undefined
      ? ''
      : await getStorage().presignShow({
          bucket: 'originals',
          key: gallerySizeKey(shown.photo, shown.pipelineVersion, size),
          now: new Date(),
        });
  const rate =
    shop.output.taxBp === 0
      ? null
      : new Intl.NumberFormat(ctx.locale, { style: 'percent', maximumFractionDigits: 2 }).format(
          shop.output.taxBp / 10_000,
        );
  return page(
    t('portal.print.title'),
    <PortalPrintForm
      action={`${photoPath(ref, photo)}/print`}
      back={photoPath(ref, photo)}
      t={t}
      view={{
        title: t('portal.gallery.photo', {
          n: gallery.photos.indexOf(shown) + 1,
          total: gallery.photos.length,
        }),
        picture: { src, srcSet: '', width: shown.width, height: shown.height, blur: shown.blur },
        products: shop.output.products.map((product) => ({
          product: product.product,
          label: `${product.name} ${product.sizeLabel} · ${printMoney(product.priceMinor, shop.output.currency, ctx.locale)}`,
        })),
        shipping: printMoney(shop.output.shippingMinor, shop.output.currency, ctx.locale),
        taxRate: rate,
        values: returned?.values ?? { quantity: '1' },
        problems: returned?.problems ?? {},
        closed: !shop.output.open,
      }}
    />,
    returned === undefined ? 200 : 422,
  );
}

/** The press that orders: priced by the command, then on to the order's page and Stripe. */
export async function orderPrint(
  ref: string,
  photo: string,
  data: FormData,
  ctx: PortalContext,
  actor: PortalActor,
): Promise<PortalAnswer> {
  const values: PrintFormView['values'] = {};
  for (const name of Object.keys(PRINT_FIELDS) as (keyof typeof PRINT_FIELDS)[]) {
    values[name] = field(data, PRINT_FIELDS[name]).slice(0, 200);
  }
  const quantity = Number(values.quantity);
  try {
    const ordered = await getKernel().run(
      commands.print.order,
      {
        ref,
        photo,
        product: values.product ?? '',
        quantity: Number.isInteger(quantity) ? quantity : 0,
        shipTo: {
          name: values.name ?? '',
          addr1: values.addr1 ?? '',
          addr2: (values.addr2 ?? '').trim() === '' ? null : (values.addr2 ?? null),
          city: values.city ?? '',
          state: values.state ?? '',
          zip: values.zip ?? '',
        },
        locale: ctx.locale,
        // A client who leaves Stripe's page comes back to the photograph.
        sealedReturn: seal(
          getEnv().AUTH_SECRET,
          `${ctx.origin}${photoPath(ref, photo)}`,
          RETURN_PURPOSE,
        ),
      },
      actor,
    );
    if (ordered.status !== 'done') throw new Error('An order must not need approval.');
    return back(`${PRINTS_PREFIX}${ordered.output.orderId}`);
  } catch (error) {
    if (!isCommandError(error) || error.code !== 'invalid_input') throw error;
    const problems: PrintFormView['problems'] = {};
    for (const issue of error.issues) {
      const name = issue.path.split('.').at(-1);
      if (name !== undefined && name in PRINT_FIELDS)
        problems[name as keyof typeof PRINT_FIELDS] = true;
    }
    return printFormPage(ref, photo, ctx, actor, { values, problems });
  }
}

/** An order's page: on to Stripe, waiting, and then where the prints are. */
export async function printOrderPage(
  url: URL,
  orderId: string,
  ctx: PortalContext,
  actor: PortalActor,
): Promise<PortalAnswer> {
  const t = siteTranslator(ctx.locale);
  let order;
  try {
    const result = await getKernel().run(commands.print.orderView, { orderId }, actor);
    if (result.status !== 'done') throw new Error('Reading an order must not need approval.');
    order = result.output;
  } catch (error) {
    if (isCommandError(error) && error.code === 'not_found') return back('/_portal');
    throw error;
  }
  let state: PrintOrderState;
  let refresh: number | undefined;
  if (order.status === 'awaiting_payment') {
    if (order.checkoutFailed) state = 'failed';
    else if (url.searchParams.get('paid') !== null) [state, refresh] = ['confirming', 2];
    else if (order.checkoutUrl !== null) return back(order.checkoutUrl);
    else [state, refresh] = ['preparing', 1];
  } else if (order.status === 'paid' || order.status === 'placing') {
    [state, refresh] = ['paid', 2];
  } else if (order.status === 'placed') {
    [state, refresh] = ['placed', 3];
  } else if (order.status === 'accepted' || order.status === 'shipped') {
    state = order.status;
    if (order.status === 'accepted') refresh = 5;
  } else {
    state = 'problem';
  }
  const view = {
    state,
    what: `${order.name} ${order.sizeLabel}`,
    quantity: order.quantity,
    prints: printMoney(order.unitMinor * order.quantity, order.currency, ctx.locale),
    shipping: printMoney(order.shippingMinor, order.currency, ctx.locale),
    tax: order.taxMinor === 0 ? null : printMoney(order.taxMinor, order.currency, ctx.locale),
    total: printMoney(order.totalMinor, order.currency, ctx.locale),
    shipTo: `${order.shipTo.name}, ${order.shipTo.addr1}, ${order.shipTo.city} ${order.shipTo.state} ${order.shipTo.zip}`,
    tracking:
      order.trackingNumber === null
        ? null
        : { carrier: order.carrier ?? '', number: order.trackingNumber, url: order.trackingUrl },
    galleryHref: galleryPath(order.galleryRef),
  };
  const address = `${PRINTS_PREFIX}${orderId}`;
  return {
    ...page(view.what, <PortalPrintOrder view={view} t={t} />),
    // While it moves on its own, the page reloads itself, to its own address without `paid`.
    ...(refresh === undefined
      ? {}
      : {
          refresh: { seconds: refresh, to: state === 'confirming' ? `${address}?paid=1` : address },
        }),
  };
}
