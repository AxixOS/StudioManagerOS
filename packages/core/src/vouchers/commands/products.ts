/**
 * What a studio sells as a voucher (ADR 0052): a session at a price with its
 * VAT rate, or a value from amounts it offers, valid as long as the studio
 * chooses. A product is offered once switched on; one taken off sale keeps
 * the vouchers already sold, and a removed one can be put back.
 */
import { queries, VOUCHER_KINDS } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';

const money = z.int().min(50, 'too_small').max(10_000_000, 'too_big');

export const productDto = z.strictObject({
  id: z.uuid(),
  kind: z.enum(VOUCHER_KINDS),
  name: z.string(),
  description: z.string().nullable(),
  currency: z.string(),
  priceMinor: z.int().nullable(),
  rateBp: z.int().nullable(),
  amounts: z.array(z.int()).nullable(),
  validityMonths: z.int().nullable(),
  onSale: z.boolean(),
  removed: z.boolean(),
});

const toDto = (p: queries.vouchers.VoucherProduct): z.infer<typeof productDto> => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  description: p.description,
  currency: p.currency,
  priceMinor: p.priceMinor,
  rateBp: p.rateBp,
  amounts: p.amounts,
  validityMonths: p.validityMonths,
  onSale: p.onSale,
  removed: p.deletedAt !== null,
});

/** What a person sets on a product; its kind and currency are fixed once it exists. */
const fields = z.strictObject({
  name: z.string().trim().min(1, 'name_missing').max(120, 'name_too_long'),
  description: z
    .string()
    .trim()
    .max(600, 'too_long')
    .transform((value) => (value === '' ? null : value))
    .nullable(),
  priceMinor: money.nullable(),
  rateBp: z.int().min(0).max(10_000).nullable(),
  amounts: z.array(money).min(1, 'amounts_missing').max(8, 'too_many').nullable(),
  /** `null`: no end date, the default. */
  validityMonths: z.int().min(1).max(360).nullable(),
  onSale: z.boolean(),
});

function shapeOf(kind: 'session' | 'value', input: z.infer<typeof fields>) {
  if (kind === 'session') {
    if (input.priceMinor === null || input.rateBp === null) {
      throw new CommandError('invalid_input', 'price_missing', [
        { path: 'priceMinor', code: 'price_missing' },
      ]);
    }
    return { priceMinor: input.priceMinor, rateBp: input.rateBp, amounts: null };
  }
  if (input.amounts === null) {
    throw new CommandError('invalid_input', 'amounts_missing', [
      { path: 'amounts', code: 'amounts_missing' },
    ]);
  }
  return {
    priceMinor: null,
    rateBp: null,
    amounts: [...new Set(input.amounts)].sort((a, b) => a - b),
  };
}

export const voucherProductList = defineCommand({
  name: 'voucher-product.list',
  summary: 'List the studio’s voucher products, on sale or not, and the removed ones.',
  input: z.strictObject({ removed: z.boolean().default(false) }),
  output: z.strictObject({ products: z.array(productDto) }),
  permission: 'vouchers:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, { removed }) {
    const rows = await queries.vouchers.listProducts(ctx.tx, { onSaleOnly: false, removed });
    return { products: rows.map(toDto) };
  },
});

export const voucherProductAdd = defineCommand({
  name: 'voucher-product.add',
  summary: 'Add a voucher product: a session at a price with its VAT rate, or a value in amounts.',
  input: fields.extend({ kind: z.enum(VOUCHER_KINDS) }),
  output: productDto,
  permission: 'vouchers:edit',
  effect: 'write',
  async handler(ctx, input) {
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    const existing = await queries.vouchers.listProducts(ctx.tx, { onSaleOnly: false });
    const product = await queries.vouchers.insertProduct(ctx.tx, {
      studioId: ctx.studioId,
      kind: input.kind,
      name: input.name,
      description: input.description,
      currency: studio.currency,
      ...shapeOf(input.kind, input),
      validityMonths: input.validityMonths,
      onSale: input.onSale,
      position: existing.length,
    });
    ctx.entity('voucher-product', product.id);
    return toDto(product);
  },
});

export const voucherProductUpdate = defineCommand({
  name: 'voucher-product.update',
  summary: 'Change a voucher product. Vouchers already sold keep what they were bought as.',
  input: fields.extend({ productId: z.uuid() }),
  output: productDto,
  permission: 'vouchers:edit',
  effect: 'write',
  async handler(ctx, { productId, ...input }) {
    const product = await queries.vouchers.findProduct(ctx.tx, productId);
    if (product === undefined || product.deletedAt !== null) {
      throw new CommandError('not_found', 'voucher_product');
    }
    await queries.vouchers.updateProduct(
      ctx.tx,
      productId,
      {
        name: input.name,
        description: input.description,
        ...shapeOf(product.kind, input),
        validityMonths: input.validityMonths,
        onSale: input.onSale,
      },
      ctx.now,
    );
    ctx.entity('voucher-product', productId);
    const changed = await queries.vouchers.findProduct(ctx.tx, productId);
    if (changed === undefined) throw new CommandError('not_found', 'voucher_product');
    return toDto(changed);
  },
});

export const voucherProductRemove = defineCommand({
  name: 'voucher-product.remove',
  summary: 'Remove a voucher product, or put it back. It is off sale while removed.',
  input: z.strictObject({ productId: z.uuid(), removed: z.boolean() }),
  output: z.strictObject({ removed: z.boolean() }),
  permission: 'vouchers:edit',
  effect: 'write',
  async handler(ctx, { productId, removed }) {
    const product = await queries.vouchers.findProduct(ctx.tx, productId);
    if (product === undefined) throw new CommandError('not_found', 'voucher_product');
    await queries.vouchers.updateProduct(
      ctx.tx,
      productId,
      removed ? { deletedAt: ctx.now, onSale: false } : { deletedAt: null },
      ctx.now,
    );
    ctx.entity('voucher-product', productId);
    return { removed };
  },
});
