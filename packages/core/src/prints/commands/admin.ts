/**
 * The print shop in the admin (ADR 0055): connecting the studio's lab
 * account, the prints it sells at its own prices, its terms, and its orders.
 * The lab's price is shown here and nowhere else.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand, publicToken, uuidv7 } from '../../kernel/index.ts';
import { LAB, LAB_CURRENCY, suggestedPrice, usAddressSchema } from '../domain/prints.ts';

const sizeSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  width: z.number(),
  height: z.number(),
});

export const printShopAdmin = defineCommand({
  name: 'print.shop-admin',
  summary:
    'The print shop as the admin shows it: the lab account, its catalogue, the prints and terms.',
  input: z.strictObject({}),
  output: z.strictObject({
    currency: z.string(),
    /** WHCC is paid in dollars: a studio in another currency cannot sell prints yet. */
    currencyFits: z.boolean(),
    account: z
      .strictObject({
        status: z.enum(['connecting', 'connected', 'failed']),
        failure: z.string().nullable(),
        connectedAt: z.iso.datetime().nullable(),
        catalogueReadAt: z.iso.datetime().nullable(),
      })
      .nullable(),
    catalogue: z.array(
      z.strictObject({ productRef: z.string(), name: z.string(), sizes: z.array(sizeSchema) }),
    ),
    products: z.array(
      z.strictObject({
        id: z.uuid(),
        name: z.string(),
        sizeLabel: z.string(),
        priceMinor: z.int(),
        labPriceMinor: z.int().nullable(),
        suggestedMinor: z.int().nullable(),
        onSale: z.boolean(),
      }),
    ),
    settings: z.strictObject({
      shippingMinor: z.int(),
      taxBp: z.int(),
      returnAddress: usAddressSchema.nullable(),
    }),
  }),
  permission: 'prints:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const account = await queries.prints.findLabAccount(ctx.tx);
    const settings = await queries.prints.findPrintSettings(ctx.tx);
    return {
      currency: studio?.currency ?? LAB_CURRENCY,
      currencyFits: studio?.currency === LAB_CURRENCY,
      account:
        account === undefined
          ? null
          : {
              status: account.status,
              failure: account.failure,
              connectedAt: account.connectedAt?.toISOString() ?? null,
              catalogueReadAt: account.catalogueReadAt?.toISOString() ?? null,
            },
      catalogue: (await queries.prints.listCatalogue(ctx.tx)).map((entry) => ({
        productRef: entry.productRef,
        name: entry.name,
        sizes: z.array(sizeSchema).catch([]).parse(entry.sizes),
      })),
      products: (await queries.prints.listPrintProducts(ctx.tx, { onSaleOnly: false })).map(
        (product) => ({
          id: product.id,
          name: product.name,
          sizeLabel: product.sizeLabel,
          priceMinor: product.priceMinor,
          labPriceMinor: product.labPriceMinor,
          suggestedMinor:
            product.labPriceMinor === null ? null : suggestedPrice(product.labPriceMinor),
          onSale: product.onSale,
        }),
      ),
      settings: {
        shippingMinor: settings?.shippingMinor ?? 0,
        taxBp: settings?.taxBp ?? 0,
        returnAddress: usAddressSchema
          .nullable()
          .catch(null)
          .parse(settings?.returnAddress ?? null),
      },
    };
  },
});

export const printConnect = defineCommand({
  name: 'print.connect',
  summary: 'Connect the studio’s own WHCC account by its API key, sealed before it is kept.',
  // The web app seals the key the moment it arrives; only the jobs app can open it.
  input: z.strictObject({ sealedKey: z.string().min(20).max(4_000) }),
  output: z.strictObject({ status: z.literal('connecting') }),
  permission: 'prints:connect',
  effect: 'write',
  category: 'credentials',
  redact: () => ({}),
  async handler(ctx, { sealedKey }) {
    const existing = await queries.prints.findLabAccount(ctx.tx);
    const account = await queries.prints.saveLabKey(
      ctx.tx,
      {
        studioId: ctx.studioId,
        sealedKey,
        webhookRef: existing?.webhookRef ?? publicToken(),
        connectedBy: actorId(ctx.actor),
      },
      ctx.now,
    );
    await ctx.emit('print/account.connecting', {
      studioId: ctx.studioId,
      attemptId: uuidv7(ctx.now),
    });
    ctx.entity('lab-account', account.id);
    return { status: 'connecting' as const };
  },
});

const priceSchema = z.int().min(1, 'price_missing').max(100_000_00);

export const printProductAdd = defineCommand({
  name: 'print.product-add',
  summary:
    'Sell a print: one product of the lab’s catalogue in one size, at the studio’s own price.',
  input: z.strictObject({
    productRef: z.string().min(1).max(200),
    sizeId: z.string().min(1).max(200),
    name: z.string().trim().min(1, 'name_missing').max(80),
    priceMinor: priceSchema,
  }),
  output: z.strictObject({ productId: z.uuid() }),
  permission: 'prints:edit',
  effect: 'write',
  async handler(ctx, input) {
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio?.currency !== LAB_CURRENCY) throw new CommandError('conflict', 'currency_not_usd');
    const entry = await queries.prints.findCatalogueEntry(ctx.tx, input.productRef);
    const size = z
      .array(sizeSchema)
      .catch([])
      .parse(entry?.sizes)
      .find((each) => each.id === input.sizeId);
    if (entry === undefined || size === undefined)
      throw new CommandError('not_found', 'lab_product');
    const product = await queries.prints.insertPrintProduct(ctx.tx, {
      studioId: ctx.studioId,
      lab: LAB,
      productRef: entry.productRef,
      sizeId: size.id,
      name: input.name,
      sizeLabel: size.label,
      priceMinor: input.priceMinor,
      currency: LAB_CURRENCY,
    });
    await ctx.emit('print/product.added', { studioId: ctx.studioId, productId: product.id });
    ctx.entity('print-product', product.id);
    return { productId: product.id };
  },
});

export const printProductUpdate = defineCommand({
  name: 'print.product-update',
  summary: 'Change a print’s name, price or whether it is on sale, or remove it with undo.',
  input: z.strictObject({
    productId: z.uuid(),
    name: z.string().trim().min(1, 'name_missing').max(80),
    priceMinor: priceSchema,
    onSale: z.boolean(),
    removed: z.boolean(),
  }),
  output: z.strictObject({ productId: z.uuid() }),
  permission: 'prints:edit',
  effect: 'write',
  async handler(ctx, input) {
    const product = await queries.prints.findPrintProduct(ctx.tx, input.productId);
    if (product === undefined) throw new CommandError('not_found', 'print_product');
    await queries.prints.updatePrintProduct(
      ctx.tx,
      product.id,
      {
        name: input.name,
        priceMinor: input.priceMinor,
        onSale: input.onSale,
        deletedAt: input.removed ? (product.deletedAt ?? ctx.now) : null,
      },
      ctx.now,
    );
    ctx.entity('print-product', product.id);
    return { productId: product.id };
  },
});

export const printSettingsSave = defineCommand({
  name: 'print.settings-save',
  summary:
    'Set the print shop’s terms: one shipping fee per order, one tax rate, the label’s return address.',
  input: z.strictObject({
    shippingMinor: z.int().min(0).max(1_000_00),
    taxBp: z.int().min(0).max(5_000),
    returnAddress: usAddressSchema.nullable(),
  }),
  output: z.strictObject({ saved: z.literal(true) }),
  permission: 'prints:edit',
  effect: 'write',
  async handler(ctx, input) {
    await queries.prints.savePrintSettings(ctx.tx, { studioId: ctx.studioId, ...input }, ctx.now);
    ctx.entity('print-settings', ctx.studioId);
    return { saved: true as const };
  },
});

export const printOrderDto = z.strictObject({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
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
  totalMinor: z.int(),
  currency: z.string(),
  shipTo: z.string(),
  carrier: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  trackingUrl: z.string().nullable(),
  failure: z.string().nullable(),
});

export const printOrders = defineCommand({
  name: 'print.orders',
  summary: 'The studio’s paid print orders, newest first, with where each is at the lab.',
  input: z.strictObject({}),
  output: z.array(printOrderDto),
  permission: 'prints:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    return (await queries.prints.listPrintOrders(ctx.tx)).map((order) => {
      const to = usAddressSchema.safeParse(order.shipTo);
      return {
        id: order.id,
        createdAt: order.createdAt.toISOString(),
        status: order.status,
        name: order.name,
        sizeLabel: order.sizeLabel,
        quantity: order.quantity,
        totalMinor: order.totalMinor,
        currency: order.currency,
        shipTo: to.success ? `${to.data.name}, ${to.data.city} ${to.data.state}` : '',
        carrier: order.carrier,
        trackingNumber: order.trackingNumber,
        trackingUrl: order.trackingUrl,
        failure: order.failure,
      };
    });
  },
});

export const printRetryPlacing = defineCommand({
  name: 'print.retry-placing',
  summary:
    'Place again a paid print order the lab refused or that failed: the same order, the same key.',
  input: z.strictObject({ orderId: z.uuid() }),
  output: z.strictObject({ orderId: z.uuid() }),
  permission: 'prints:retry',
  effect: 'charge',
  async preview(ctx, { orderId }) {
    const order = await queries.prints.findPrintOrder(ctx.tx, orderId);
    if (order === undefined) throw new CommandError('not_found', 'print_order');
    return {
      facts: [
        { key: 'print', value: `${order.name} ${order.sizeLabel} × ${String(order.quantity)}` },
        { key: 'failure', value: order.failure ?? '' },
      ],
    };
  },
  async handler(ctx, { orderId }) {
    const order = await queries.prints.lockPrintOrder(ctx.tx, orderId);
    if (order === undefined) throw new CommandError('not_found', 'print_order');
    if (order.status !== 'failed') throw new CommandError('conflict', 'not_failed');
    await ctx.emit('print/order.paid', {
      studioId: ctx.studioId,
      orderId: order.id,
      attemptId: uuidv7(ctx.now),
    });
    ctx.entity('print-order', order.id);
    return { orderId: order.id };
  },
});
