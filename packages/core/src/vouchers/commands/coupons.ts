/**
 * Codes that take something off a voucher (ADR 0052). A code is kept in one
 * spelling and never changes; what it takes off, its limits and whether it is
 * on can. Its uses are counted from the orders that used it.
 */
import { COUPON_KINDS, isUniqueViolation, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { normalizeCouponCode } from '../domain/price.ts';

const DAY = 86_400_000;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date_invalid');

const couponDto = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  kind: z.enum(COUPON_KINDS),
  value: z.int(),
  currency: z.string().nullable(),
  maxUses: z.int().nullable(),
  uses: z.int(),
  validFrom: z.string().nullable(),
  validUntil: z.string().nullable(),
  productIds: z.array(z.uuid()).nullable(),
  active: z.boolean(),
});

const terms = z
  .strictObject({
    kind: z.enum(COUPON_KINDS),
    /** Basis points for a percentage, minor units for an amount. */
    value: z.int().min(1, 'too_small'),
    maxUses: z.int().min(1).max(1_000_000).nullable(),
    validFrom: date.nullable(),
    validUntil: date.nullable(),
    productIds: z.array(z.uuid()).max(100).nullable(),
    active: z.boolean(),
  })
  .refine((c) => c.kind !== 'percent' || c.value <= 10_000, {
    message: 'too_big',
    path: ['value'],
  })
  .refine((c) => c.validFrom === null || c.validUntil === null || c.validFrom <= c.validUntil, {
    message: 'ends_before_it_starts',
    path: ['validUntil'],
  });

export const couponList = defineCommand({
  name: 'coupon.list',
  summary: 'List the studio’s coupons, with how often each was used.',
  input: z.strictObject({}),
  output: z.strictObject({ coupons: z.array(couponDto) }),
  permission: 'vouchers:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const since = new Date(ctx.now.getTime() - DAY);
    const rows = await queries.vouchers.listCoupons(ctx.tx);
    return {
      coupons: await Promise.all(
        rows.map(async (c) => ({
          id: c.id,
          code: c.code,
          kind: c.kind,
          value: c.value,
          currency: c.currency,
          maxUses: c.maxUses,
          uses: await queries.vouchers.couponUses(ctx.tx, c.id, since),
          validFrom: c.validFrom,
          validUntil: c.validUntil,
          productIds: c.productIds,
          active: c.active,
        })),
      ),
    };
  },
});

export const couponAdd = defineCommand({
  name: 'coupon.add',
  summary: 'Add a coupon: a code that takes a percentage or an amount off a voucher.',
  input: z.intersection(
    z.strictObject({ code: z.string().trim().min(1, 'code_missing').max(40, 'too_long') }),
    terms,
  ),
  output: z.strictObject({ id: z.uuid(), code: z.string() }),
  permission: 'vouchers:edit',
  effect: 'write',
  async handler(ctx, input) {
    const code = normalizeCouponCode(input.code);
    if (!/^[A-Z0-9]{3,32}$/.test(code)) {
      throw new CommandError('invalid_input', 'code_invalid', [
        { path: 'code', code: 'code_invalid' },
      ]);
    }
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    try {
      const coupon = await queries.vouchers.insertCoupon(ctx.tx, {
        studioId: ctx.studioId,
        code,
        kind: input.kind,
        value: input.value,
        currency: input.kind === 'amount' ? studio.currency : null,
        maxUses: input.maxUses,
        validFrom: input.validFrom,
        validUntil: input.validUntil,
        productIds: input.productIds,
        active: input.active,
      });
      ctx.entity('coupon', coupon.id);
      return { id: coupon.id, code };
    } catch (error) {
      if (isUniqueViolation(error, 'coupons_code_once')) {
        throw new CommandError('conflict', 'code_taken', [{ path: 'code', code: 'code_taken' }]);
      }
      throw error;
    }
  },
});

export const couponUpdate = defineCommand({
  name: 'coupon.update',
  summary: 'Change what a coupon takes off, its limits, or switch it on or off. Its code stays.',
  input: z.intersection(z.strictObject({ couponId: z.uuid() }), terms),
  output: z.strictObject({ updated: z.literal(true) }),
  permission: 'vouchers:edit',
  effect: 'write',
  async handler(ctx, { couponId, ...input }) {
    const coupon = await queries.vouchers.findCoupon(ctx.tx, couponId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (coupon === undefined || studio === undefined) throw new CommandError('not_found', 'coupon');
    if (input.kind !== coupon.kind) {
      throw new CommandError('invalid_input', 'kind_fixed', [{ path: 'kind', code: 'kind_fixed' }]);
    }
    await queries.vouchers.updateCoupon(
      ctx.tx,
      couponId,
      {
        value: input.value,
        currency: input.kind === 'amount' ? studio.currency : null,
        maxUses: input.maxUses,
        validFrom: input.validFrom,
        validUntil: input.validUntil,
        productIds: input.productIds,
        active: input.active,
      },
      ctx.now,
    );
    ctx.entity('coupon', couponId);
    return { updated: true as const };
  },
});
