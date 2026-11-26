/**
 * Prints in the portal (ADR 0055): what a photograph of an open gallery can be
 * printed as, ordering it, and the order's own page. The price comes from the
 * studio's rows; the form names a print, a quantity and an address, nothing
 * that costs anything. The lab's price never appears here.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { openness } from '../../galleries/domain/galleries.ts';
import { viewersGallery } from '../../galleries/commands/portal.ts';
import { portalActorOf } from '../../portal/commands/sign-in.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { LAB_CURRENCY, priceOrder, QUANTITY_MAX, usAddressSchema } from '../domain/prints.ts';

const refSchema = z.string().regex(/^[a-f0-9]{32}$/);

/** The studio sells prints now: its lab account is connected, it is paid in dollars, it takes cards. */
async function shopIsOpen(tx: Parameters<typeof queries.prints.findLabAccount>[0]) {
  const account = await queries.prints.findLabAccount(tx);
  const stripe = await queries.payments.findStripeAccount(tx);
  return account?.status === 'connected' && stripe?.cardPayments === 'active';
}

export const printShop = defineCommand({
  name: 'print.shop',
  summary:
    'What a photograph of a gallery can be printed as, at the studio’s prices, and its terms.',
  input: z.strictObject({ ref: refSchema }),
  output: z.strictObject({
    open: z.boolean(),
    currency: z.string(),
    shippingMinor: z.int(),
    taxBp: z.int(),
    products: z.array(
      z.strictObject({
        product: z.uuid(),
        name: z.string(),
        sizeLabel: z.string(),
        priceMinor: z.int(),
      }),
    ),
  }),
  permission: 'prints:read',
  effect: 'read',
  exposure: { portal: true },
  async handler(ctx, { ref }) {
    const me = portalActorOf(ctx.actor);
    const { gallery } = await viewersGallery(ctx.tx, me, ref);
    const settings = await queries.prints.findPrintSettings(ctx.tx);
    const open = openness(gallery, ctx.now) === 'open' && (await shopIsOpen(ctx.tx));
    const products = open
      ? await queries.prints.listPrintProducts(ctx.tx, { onSaleOnly: true })
      : [];
    return {
      open: open && products.length > 0,
      currency: LAB_CURRENCY,
      shippingMinor: settings?.shippingMinor ?? 0,
      taxBp: settings?.taxBp ?? 0,
      products: products.map((product) => ({
        product: product.id,
        name: product.name,
        sizeLabel: product.sizeLabel,
        priceMinor: product.priceMinor,
      })),
    };
  },
});

export const printOrder = defineCommand({
  name: 'print.order',
  summary:
    'Order prints of a gallery photograph: priced here from the studio’s rows, paid by card before it is placed.',
  input: z.strictObject({
    ref: refSchema,
    photo: refSchema,
    product: z.uuid(),
    quantity: z.int().min(1).max(QUANTITY_MAX),
    shipTo: usAddressSchema,
    locale: localeSchema,
    /** Where the client comes back to from Stripe, sealed by the site's route. */
    sealedReturn: z.string().min(20).max(4_000),
  }),
  output: z.strictObject({ orderId: z.uuid(), checkoutId: z.uuid() }),
  permission: 'prints:read',
  effect: 'write',
  exposure: { portal: true },
  redact: (input) => ({ ref: input.ref, product: input.product, quantity: input.quantity }),
  async handler(ctx, input) {
    const me = portalActorOf(ctx.actor);
    const { gallery } = await viewersGallery(ctx.tx, me, input.ref);
    if (openness(gallery, ctx.now) !== 'open') throw new CommandError('conflict', 'gallery_closed');
    if (!(await shopIsOpen(ctx.tx))) throw new CommandError('conflict', 'prints_closed');
    const photo = (await queries.galleries.photosOf(ctx.tx, gallery.id)).find(
      (each) => each.publicId === input.photo && each.status === 'ready',
    );
    if (photo === undefined) throw new CommandError('not_found', 'photo');
    const product = await queries.prints.findPrintProduct(ctx.tx, input.product);
    if (product === undefined || product.deletedAt !== null || !product.onSale) {
      throw new CommandError('not_found', 'print_product');
    }
    const settings = await queries.prints.findPrintSettings(ctx.tx);
    const shippingMinor = settings?.shippingMinor ?? 0;
    const taxBp = settings?.taxBp ?? 0;
    const price = priceOrder({
      unitMinor: product.priceMinor,
      quantity: input.quantity,
      shippingMinor,
      taxBp,
    });
    const order = await queries.prints.insertPrintOrder(ctx.tx, {
      studioId: ctx.studioId,
      galleryId: gallery.id,
      viewerId: me.viewerId,
      assetId: photo.assetId,
      productId: product.id,
      lab: product.lab,
      productRef: product.productRef,
      sizeId: product.sizeId,
      name: product.name,
      sizeLabel: product.sizeLabel,
      quantity: input.quantity,
      unitMinor: product.priceMinor,
      shippingMinor,
      taxBp,
      taxMinor: price.taxMinor,
      totalMinor: price.totalMinor,
      currency: product.currency,
      shipTo: input.shipTo,
      locale: input.locale,
    });
    const checkout = await queries.payments.insertCheckout(ctx.tx, {
      studioId: ctx.studioId,
      printOrderId: order.id,
      amountMinor: price.totalMinor,
      currency: product.currency,
      balanceVersion: 0,
      sealedReturn: input.sealedReturn,
    });
    await ctx.emit('payments/checkout.requested', {
      studioId: ctx.studioId,
      checkoutId: checkout.id,
    });
    ctx.entity('print-order', order.id);
    return { orderId: order.id, checkoutId: checkout.id };
  },
});

export const printOrderView = defineCommand({
  name: 'print.order-view',
  summary: 'A print order as its viewer sees it: what, what it cost, and where it is.',
  input: z.strictObject({ orderId: z.uuid() }),
  output: z.strictObject({
    status: z.enum([
      'awaiting_payment',
      'paid',
      'placing',
      'placed',
      'accepted',
      'rejected',
      'shipped',
      'cancelled',
      'failed',
    ]),
    name: z.string(),
    sizeLabel: z.string(),
    quantity: z.int(),
    unitMinor: z.int(),
    shippingMinor: z.int(),
    taxMinor: z.int(),
    totalMinor: z.int(),
    currency: z.string(),
    shipTo: usAddressSchema,
    galleryRef: z.string(),
    carrier: z.string().nullable(),
    trackingNumber: z.string().nullable(),
    trackingUrl: z.string().nullable(),
    /** Stripe's page while the order waits for payment. */
    checkoutUrl: z.url().nullable(),
    checkoutFailed: z.boolean(),
  }),
  permission: 'prints:read',
  effect: 'read',
  exposure: { portal: true },
  async handler(ctx, { orderId }) {
    const me = portalActorOf(ctx.actor);
    const order = await queries.prints.findPrintOrder(ctx.tx, orderId);
    // Somebody else's order is "not found", exactly as one that does not exist.
    if (order?.viewerId !== me.viewerId) throw new CommandError('not_found', 'print_order');
    const gallery = await queries.galleries.findGallery(ctx.tx, order.galleryId);
    const checkout = await queries.prints.checkoutOfPrintOrder(ctx.tx, order.id);
    const open =
      checkout?.status === 'open' && (checkout.expiresAt?.getTime() ?? 0) > ctx.now.getTime();
    return {
      status: order.status,
      name: order.name,
      sizeLabel: order.sizeLabel,
      quantity: order.quantity,
      unitMinor: order.unitMinor,
      shippingMinor: order.shippingMinor,
      taxMinor: order.taxMinor,
      totalMinor: order.totalMinor,
      currency: order.currency,
      shipTo: usAddressSchema.parse(order.shipTo),
      galleryRef: gallery?.ref ?? '',
      carrier: order.carrier,
      trackingNumber: order.trackingNumber,
      trackingUrl: order.trackingUrl,
      checkoutUrl: open && checkout.url !== null ? checkout.url : null,
      checkoutFailed: checkout?.status === 'failed',
    };
  },
});
