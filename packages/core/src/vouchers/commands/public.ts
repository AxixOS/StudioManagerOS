/**
 * The voucher shop on a studio's site (ADR 0052). A visitor reads the products
 * on sale, chooses one and orders it. The order's price comes from the product
 * and the coupon, worked out here and never taken from the form; it is paid
 * through the checkout of Phase 10. A product is named on the page by a key
 * made from its name, never by its id.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { minimumCharge } from '../../payments/domain/checkout.ts';
import { takesCards, todayFor } from '../../payments/commands/ledger.ts';
import { slugify } from '../../studios/domain/slug.ts';
import { couponProblem, normalizeCouponCode, saleTax, voucherPrice } from '../domain/price.ts';

const DAY = 86_400_000;

/** Each product on sale with its key: its name as a slug, numbered where two share one. */
async function onSale(tx: StudioTx) {
  const products = await queries.vouchers.listProducts(tx, { onSaleOnly: true });
  const seen = new Map<string, number>();
  return products.map((product) => {
    const base = slugify(product.name) || 'voucher';
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { product, key: count === 1 ? base : `${base}-${String(count)}` };
  });
}

export const voucherShop = defineCommand({
  name: 'voucher.shop',
  summary: 'Show the voucher products a studio has on sale, and whether they can be paid by card.',
  input: z.strictObject({}),
  output: z.strictObject({
    products: z.array(
      z.strictObject({
        key: z.string(),
        kind: z.enum(['session', 'value']),
        name: z.string(),
        description: z.string().nullable(),
        currency: z.string(),
        priceMinor: z.int().nullable(),
        amounts: z.array(z.int()).nullable(),
        validityMonths: z.int().nullable(),
      }),
    ),
    payable: z.boolean(),
  }),
  permission: 'vouchers:read',
  effect: 'read',
  exposure: { site: true, mcpPublic: true },
  async handler(ctx) {
    return {
      products: (await onSale(ctx.tx)).map(({ product, key }) => ({
        key,
        kind: product.kind,
        name: product.name,
        description: product.description,
        currency: product.currency,
        priceMinor: product.priceMinor,
        amounts: product.amounts,
        validityMonths: product.validityMonths,
      })),
      payable: (await takesCards(ctx.tx)) !== undefined,
    };
  },
});

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'too_long')
    .transform((value) => (value === '' ? null : value))
    .nullable();

export const voucherOrder = defineCommand({
  name: 'voucher.order',
  summary:
    'A visitor orders a voucher on the studio’s site: priced here from the product and a coupon, then paid by card.',
  input: z.strictObject({
    productKey: z.string().regex(/^[a-z0-9-]{1,80}$/, 'product_unknown'),
    /** For a value voucher: one of the amounts the studio offers. */
    amountMinor: z.int().positive().nullable(),
    buyerName: z.string().trim().min(1, 'name_missing').max(120, 'too_long'),
    buyerEmail: z.email('email_invalid').max(254),
    recipientName: optional(120),
    recipientEmail: z.email('email_invalid').max(254).nullable(),
    message: optional(500),
    /** For a gift: the day the recipient gets it. */
    sendOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'date_invalid')
      .nullable(),
    couponCode: optional(40),
    locale: z.enum(['de', 'en']),
    /** Where Stripe sends the buyer back to, sealed by the site. */
    sealedReturn: z.string().min(20).max(4_000),
  }),
  output: z.strictObject({ orderId: z.uuid(), checkoutId: z.uuid() }),
  permission: 'vouchers:edit',
  effect: 'write',
  exposure: { siteForm: true, mcpPublic: true },
  async handler(ctx, input) {
    const found = (await onSale(ctx.tx)).find(({ key }) => key === input.productKey);
    if (found === undefined) throw new CommandError('not_found', 'voucher_product');
    const { product } = found;
    if ((await takesCards(ctx.tx)) === undefined) {
      throw new CommandError('conflict', 'payments_unavailable');
    }
    const valueMinor = product.kind === 'session' ? product.priceMinor : input.amountMinor;
    if (
      valueMinor === null ||
      (product.kind === 'value' && !product.amounts?.includes(valueMinor))
    ) {
      throw new CommandError('invalid_input', 'amount_not_offered', [
        { path: 'amountMinor', code: 'amount_not_offered' },
      ]);
    }
    const today = await todayFor(ctx.tx, ctx.studioId, ctx.now);
    if (input.sendOn !== null) {
      const last = new Date(ctx.now.getTime() + 366 * DAY).toISOString().slice(0, 10);
      if (input.sendOn < today || input.sendOn > last || input.recipientEmail === null) {
        throw new CommandError('invalid_input', 'send_on_invalid', [
          { path: 'sendOn', code: 'send_on_invalid' },
        ]);
      }
    }

    let coupon: Awaited<ReturnType<typeof queries.vouchers.lockCouponByCode>>;
    if (input.couponCode !== null) {
      coupon = await queries.vouchers.lockCouponByCode(
        ctx.tx,
        normalizeCouponCode(input.couponCode),
      );
      const uses =
        coupon === undefined
          ? 0
          : await queries.vouchers.couponUses(ctx.tx, coupon.id, new Date(ctx.now.getTime() - DAY));
      const problem =
        coupon === undefined
          ? 'coupon_unknown'
          : couponProblem(coupon, {
              productId: product.id,
              currency: product.currency,
              today,
              uses,
            });
      if (problem !== null) {
        throw new CommandError('invalid_input', problem, [{ path: 'couponCode', code: problem }]);
      }
    }
    const { priceMinor, discountMinor } = voucherPrice(
      valueMinor,
      coupon ?? null,
      minimumCharge(product.currency),
    );
    // A session voucher's sale is taxed now (single-purpose); a value voucher's when it is spent.
    const tax =
      product.kind === 'session' && product.rateBp !== null
        ? { rateBp: product.rateBp, ...saleTax(priceMinor, product.rateBp) }
        : { rateBp: null, netMinor: null, taxMinor: null };

    const order = await queries.vouchers.insertOrder(ctx.tx, {
      studioId: ctx.studioId,
      productId: product.id,
      kind: product.kind,
      productName: product.name,
      valueMinor,
      priceMinor,
      currency: product.currency,
      ...tax,
      couponId: coupon?.id ?? null,
      discountMinor,
      buyerName: input.buyerName,
      buyerEmail: input.buyerEmail,
      recipientName: input.recipientName,
      recipientEmail: input.recipientEmail,
      message: input.message,
      sendOn: input.sendOn,
      locale: input.locale,
      validityMonths: product.validityMonths,
    });
    const checkout = await queries.payments.insertCheckout(ctx.tx, {
      studioId: ctx.studioId,
      voucherOrderId: order.id,
      amountMinor: priceMinor,
      currency: product.currency,
      balanceVersion: 0,
      sealedReturn: input.sealedReturn,
    });
    await ctx.emit('payments/checkout.requested', {
      studioId: ctx.studioId,
      checkoutId: checkout.id,
    });
    return { orderId: order.id, checkoutId: checkout.id };
  },
});

export const voucherOrderState = defineCommand({
  name: 'voucher.order-state',
  summary: 'Say where a voucher order is: being paid, paid and on its way by email, or stopped.',
  input: z.strictObject({ checkoutId: z.uuid() }),
  output: z.strictObject({
    status: z.enum(['requested', 'paid', 'refunded', 'failed']),
    productName: z.string(),
    /** Stripe's page while the session is open. */
    checkoutUrl: z.url().nullable(),
    checkoutFailed: z.boolean(),
    sendOn: z.string().nullable(),
  }),
  permission: 'vouchers:read',
  effect: 'read',
  exposure: { site: true },
  async handler(ctx, { checkoutId }) {
    const checkout = await queries.payments.findCheckout(ctx.tx, checkoutId);
    const order =
      checkout?.voucherOrderId == null
        ? undefined
        : await queries.vouchers.findOrder(ctx.tx, checkout.voucherOrderId);
    if (checkout === undefined || order === undefined) {
      throw new CommandError('not_found', 'voucher_order');
    }
    const open =
      checkout.status === 'open' && (checkout.expiresAt?.getTime() ?? 0) > ctx.now.getTime();
    return {
      status: order.status,
      productName: order.productName,
      checkoutUrl: open ? checkout.url : null,
      checkoutFailed: checkout.status === 'failed',
      sendOn: order.sendOn,
    };
  },
});
