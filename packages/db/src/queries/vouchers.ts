/**
 * Vouchers and coupons (ADR 0052): what a studio sells, what was bought, the
 * vouchers that came of it, and the codes that take something off. What is
 * left of a voucher is read from the payments it made, never stored.
 */
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { qualified } from './qualified.ts';
import {
  coupons,
  payments,
  voucherOrders,
  voucherProducts,
  vouchers,
  type VoucherOrderStatus,
} from '../schema/index.ts';

export type VoucherProduct = typeof voucherProducts.$inferSelect;
export type Coupon = typeof coupons.$inferSelect;
export type VoucherOrder = typeof voucherOrders.$inferSelect;
export type Voucher = typeof vouchers.$inferSelect;

// ── Products ────────────────────────────────────────────────────────────────

export async function listProducts(
  tx: StudioTx,
  options: { onSaleOnly: boolean; removed?: boolean },
): Promise<VoucherProduct[]> {
  return tx
    .select()
    .from(voucherProducts)
    .where(
      and(
        options.removed === true
          ? sql`${voucherProducts.deletedAt} is not null`
          : isNull(voucherProducts.deletedAt),
        options.onSaleOnly ? eq(voucherProducts.onSale, true) : undefined,
      ),
    )
    .orderBy(asc(voucherProducts.position), asc(voucherProducts.createdAt));
}

export async function findProduct(tx: StudioTx, id: string): Promise<VoucherProduct | undefined> {
  const rows = await tx.select().from(voucherProducts).where(eq(voucherProducts.id, id)).limit(1);
  return rows[0];
}

export async function insertProduct(
  tx: StudioTx,
  product: typeof voucherProducts.$inferInsert,
): Promise<VoucherProduct> {
  const rows = await tx.insert(voucherProducts).values(product).returning();
  return rows[0] as VoucherProduct;
}

export async function updateProduct(
  tx: StudioTx,
  id: string,
  change: Partial<
    Pick<
      VoucherProduct,
      | 'name'
      | 'description'
      | 'priceMinor'
      | 'rateBp'
      | 'amounts'
      | 'validityMonths'
      | 'onSale'
      | 'position'
      | 'deletedAt'
    >
  >,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(voucherProducts)
    .set({ ...change, updatedAt: now })
    .where(eq(voucherProducts.id, id))
    .returning({ id: voucherProducts.id });
  return rows.length > 0;
}

// ── Coupons ─────────────────────────────────────────────────────────────────

export async function listCoupons(tx: StudioTx): Promise<Coupon[]> {
  return tx.select().from(coupons).orderBy(desc(coupons.createdAt), desc(coupons.id));
}

export async function findCoupon(tx: StudioTx, id: string): Promise<Coupon | undefined> {
  const rows = await tx.select().from(coupons).where(eq(coupons.id, id)).limit(1);
  return rows[0];
}

/** The coupon of a code, locked: its last use is taken by one order only. */
export async function lockCouponByCode(tx: StudioTx, code: string): Promise<Coupon | undefined> {
  const rows = await tx.select().from(coupons).where(eq(coupons.code, code)).for('update');
  return rows[0];
}

export async function insertCoupon(
  tx: StudioTx,
  coupon: typeof coupons.$inferInsert,
): Promise<Coupon> {
  const rows = await tx.insert(coupons).values(coupon).returning();
  return rows[0] as Coupon;
}

export async function updateCoupon(
  tx: StudioTx,
  id: string,
  change: Partial<
    Pick<
      Coupon,
      'value' | 'currency' | 'maxUses' | 'validFrom' | 'validUntil' | 'productIds' | 'active'
    >
  >,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(coupons)
    .set({ ...change, updatedAt: now })
    .where(eq(coupons.id, id))
    .returning({ id: coupons.id });
  return rows.length > 0;
}

/**
 * How many times a coupon is used: paid orders, and orders still being paid
 * that were made after `openSince` (a checkout lasts a day).
 */
export async function couponUses(tx: StudioTx, couponId: string, openSince: Date): Promise<number> {
  const rows = await tx
    .select({ uses: sql<number>`count(*)::int` })
    .from(voucherOrders)
    .where(
      and(
        eq(voucherOrders.couponId, couponId),
        or(
          eq(voucherOrders.status, 'paid'),
          and(eq(voucherOrders.status, 'requested'), gt(voucherOrders.createdAt, openSince)),
        ),
      ),
    );
  return rows[0]?.uses ?? 0;
}

// ── Orders ──────────────────────────────────────────────────────────────────

export async function insertOrder(
  tx: StudioTx,
  order: typeof voucherOrders.$inferInsert,
): Promise<VoucherOrder> {
  const rows = await tx.insert(voucherOrders).values(order).returning();
  return rows[0] as VoucherOrder;
}

export async function findOrder(tx: StudioTx, id: string): Promise<VoucherOrder | undefined> {
  const rows = await tx.select().from(voucherOrders).where(eq(voucherOrders.id, id)).limit(1);
  return rows[0];
}

export async function lockOrder(tx: StudioTx, id: string): Promise<VoucherOrder | undefined> {
  const rows = await tx.select().from(voucherOrders).where(eq(voucherOrders.id, id)).for('update');
  return rows[0];
}

export async function setOrderStatus(
  tx: StudioTx,
  id: string,
  status: VoucherOrderStatus,
  paidAt?: Date,
): Promise<void> {
  await tx
    .update(voucherOrders)
    .set({ status, ...(paidAt === undefined ? {} : { paidAt }) })
    .where(eq(voucherOrders.id, id));
}

// ── Vouchers ────────────────────────────────────────────────────────────────

/** The voucher of a paid order, made once: a second call finds the first. */
export async function issueVoucher(
  tx: StudioTx,
  voucher: typeof vouchers.$inferInsert,
): Promise<Voucher> {
  const made = await tx.insert(vouchers).values(voucher).onConflictDoNothing().returning();
  if (made[0] !== undefined) return made[0];
  const rows = await tx
    .select()
    .from(vouchers)
    .where(eq(vouchers.orderId, voucher.orderId))
    .limit(1);
  return rows[0] as Voucher;
}

export async function findVoucher(tx: StudioTx, id: string): Promise<Voucher | undefined> {
  const rows = await tx.select().from(vouchers).where(eq(vouchers.id, id)).limit(1);
  return rows[0];
}

export async function voucherOfOrder(tx: StudioTx, orderId: string): Promise<Voucher | undefined> {
  const rows = await tx.select().from(vouchers).where(eq(vouchers.orderId, orderId)).limit(1);
  return rows[0];
}

/** The voucher a typed code opens, locked: it is spent by one redemption at a time. */
export async function lockVoucherByCode(
  tx: StudioTx,
  codeHash: string,
): Promise<Voucher | undefined> {
  const rows = await tx
    .select()
    .from(vouchers)
    .where(eq(vouchers.codeHash, codeHash))
    .for('update');
  return rows[0];
}

/** What a voucher has paid so far: its payments that were not reversed. */
export async function spentOf(tx: StudioTx, voucherId: string): Promise<number> {
  const rows = await tx
    .select({ total: sql<number>`coalesce(sum(${payments.amountMinor}), 0)::int` })
    .from(payments)
    .where(and(eq(payments.voucherId, voucherId), isNull(payments.reversedAt)));
  return rows[0]?.total ?? 0;
}

export async function markVoucherSent(
  tx: StudioTx,
  id: string,
  to: 'buyer' | 'recipient',
  now: Date,
): Promise<boolean> {
  const column = to === 'buyer' ? vouchers.sentAt : vouchers.giftSentAt;
  const rows = await tx
    .update(vouchers)
    .set(to === 'buyer' ? { sentAt: now } : { giftSentAt: now })
    .where(and(eq(vouchers.id, id), isNull(column)))
    .returning({ id: vouchers.id });
  return rows.length > 0;
}

export async function voidVoucher(tx: StudioTx, id: string, now: Date): Promise<boolean> {
  const rows = await tx
    .update(vouchers)
    .set({ voidedAt: now })
    .where(and(eq(vouchers.id, id), isNull(vouchers.voidedAt)))
    .returning({ id: vouchers.id });
  return rows.length > 0;
}

/** The studio's vouchers, newest first, with their orders and what each has paid. */
export async function voucherRows(tx: StudioTx, limit = 500) {
  return tx
    .select({
      voucher: vouchers,
      order: voucherOrders,
      spentMinor: sql<number>`(select coalesce(sum(p.amount_minor), 0)::int from payments p where p.studio_id = ${qualified(vouchers.studioId)} and p.voucher_id = ${qualified(vouchers.id)} and p.reversed_at is null)`,
    })
    .from(vouchers)
    .innerJoin(
      voucherOrders,
      and(eq(voucherOrders.studioId, vouchers.studioId), eq(voucherOrders.id, vouchers.orderId)),
    )
    .orderBy(desc(vouchers.issuedAt), desc(vouchers.id))
    .limit(limit);
}

/** Orders by their ids, for the vouchers of several. */
export async function ordersByIds(tx: StudioTx, ids: readonly string[]): Promise<VoucherOrder[]> {
  if (ids.length === 0) return [];
  return tx
    .select()
    .from(voucherOrders)
    .where(inArray(voucherOrders.id, [...ids]));
}
