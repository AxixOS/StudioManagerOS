/**
 * Writing the old system's voucher products, coupons and sold vouchers (ADR
 * 0062). A sold voucher keeps only its code's hash and last four characters.
 * Nothing is emailed: an imported voucher is marked as sent, so no job sends
 * it again.
 */
import { queries } from '@studio/db';
import { saleTax, validUntil } from '../../vouchers/domain/price.ts';
import type {
  CouponNeeds,
  CouponValue,
  VoucherOrderValue,
  VoucherProductValue,
  VoucherSaleNeeds,
} from '../domain/map.ts';
import { skipped, targetOf, type WriteContext, type Written } from './writers-shared.ts';

export async function writeVoucherProduct(
  w: WriteContext,
  value: VoucherProductValue,
): Promise<Written> {
  const product = await queries.vouchers.insertProduct(w.ctx.tx, {
    ...value,
    // The old system kept no rate on a voucher: the studio's own.
    rateBp: w.rateBp,
    studioId: w.ctx.studioId,
  });
  return { targetId: product.id };
}

export async function writeCoupon(
  w: WriteContext,
  value: CouponValue,
  needs: CouponNeeds,
): Promise<Written> {
  // A code stands once in a studio.
  if ((await queries.vouchers.lockCouponByCode(w.ctx.tx, value.code)) !== undefined) {
    return skipped('code_taken');
  }
  let productIds: string[] | null = null;
  if (needs.productOldIds !== null) {
    const found = await queries.migration.targetsOf(
      w.ctx.tx,
      'voucher_products',
      needs.productOldIds,
    );
    productIds = [...found.values()];
    // A coupon for products none of which came over would apply to every product: it does not come over.
    if (productIds.length === 0) return skipped('products_not_imported');
  }
  const coupon = await queries.vouchers.insertCoupon(w.ctx.tx, {
    ...value,
    productIds,
    studioId: w.ctx.studioId,
  });
  return { targetId: coupon.id };
}

export async function writeVoucherSale(
  w: WriteContext,
  value: VoucherOrderValue,
  needs: VoucherSaleNeeds,
): Promise<Written> {
  const productId = await targetOf(w, 'voucher_products', needs.productOldId);
  if (productId === undefined) return skipped('product_not_imported');
  const product = await queries.vouchers.findProduct(w.ctx.tx, productId);
  if (product === undefined) return skipped('product_not_imported');
  if ((await queries.vouchers.lockVoucherByCode(w.ctx.tx, needs.voucher.codeHash)) !== undefined) {
    return skipped('code_taken');
  }
  // A coupon that did not come over is not named; the discount it gave stays on the order.
  const couponId =
    needs.couponOldId === null
      ? null
      : ((await targetOf(w, 'discount_coupons', needs.couponOldId)) ?? null);
  // A session voucher's sale is taxed, at the rate its product is sold at.
  const rateBp = product.rateBp ?? w.rateBp;
  const { netMinor, taxMinor } = saleTax(value.priceMinor, rateBp);
  const paidAt = value.paidAt ?? w.ctx.now;
  const order = await queries.vouchers.insertOrder(w.ctx.tx, {
    ...value,
    productId,
    productName: product.name,
    rateBp,
    netMinor,
    taxMinor,
    couponId,
    validityMonths: product.validityMonths,
    studioId: w.ctx.studioId,
  });
  const lastDay =
    needs.voucher.validUntil ??
    validUntil(paidAt.toISOString().slice(0, 10), product.validityMonths);
  // A voucher used before the move, or refunded, cannot be spent here: it is void from then.
  const voidedAt = needs.voucher.voidedAt ?? needs.redeemedAt;
  await queries.vouchers.issueVoucher(w.ctx.tx, {
    ...needs.voucher,
    validUntil: lastDay,
    voidedAt,
    // It reached its buyer through the old system: nothing here sends it again.
    sentAt: paidAt,
    orderId: order.id,
    studioId: w.ctx.studioId,
  });
  return { targetId: order.id };
}
