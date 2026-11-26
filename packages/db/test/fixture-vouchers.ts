/** The voucher rows of a fixture studio (ADR 0052): a product, a coupon, a paid order, its voucher, and a payment it made. */
import { queries, type StudioTx } from '../src/index.ts';

export async function fixtureVouchers(
  tx: StudioTx,
  f: { studioId: string; slug: string; ownerId: string; invoiceId: string; now: Date },
): Promise<void> {
  const product = await queries.vouchers.insertProduct(tx, {
    studioId: f.studioId,
    kind: 'value',
    name: `Fixture value voucher of ${f.slug}`,
    currency: 'EUR',
    amounts: [5_000, 10_000],
    onSale: true,
  });
  const coupon = await queries.vouchers.insertCoupon(tx, {
    studioId: f.studioId,
    code: `FIXTURE${f.slug
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 10)
      .toUpperCase()}`,
    kind: 'percent',
    value: 1_000,
  });
  const order = await queries.vouchers.insertOrder(tx, {
    studioId: f.studioId,
    productId: product.id,
    kind: 'value',
    productName: product.name,
    valueMinor: 5_000,
    priceMinor: 4_500,
    currency: 'EUR',
    couponId: coupon.id,
    discountMinor: 500,
    buyerName: `Fixture buyer of ${f.slug}`,
    buyerEmail: `buyer.${f.slug}@example.org`,
    locale: 'de',
  });
  await queries.vouchers.setOrderStatus(tx, order.id, 'paid', f.now);
  const voucher = await queries.vouchers.issueVoucher(tx, {
    studioId: f.studioId,
    orderId: order.id,
    kind: 'value',
    codeHash: `fixture-code-hash-${f.slug}`,
    codeHint: 'FIX1',
    valueMinor: 5_000,
    currency: 'EUR',
  });
  await queries.invoicing.insertPayment(tx, {
    studioId: f.studioId,
    documentId: f.invoiceId,
    amountMinor: 1_000,
    currency: 'EUR',
    source: 'voucher',
    voucherId: voucher.id,
    method: 'voucher',
    reference: voucher.codeHint,
    receivedOn: '2026-11-15',
    recordedBy: f.ownerId,
  });
}
