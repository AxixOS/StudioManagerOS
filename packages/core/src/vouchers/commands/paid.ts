/**
 * A voucher order Stripe says is paid, and one given back (ADR 0052). Called
 * from the one place a Stripe answer changes anything (`payments/settle.ts`),
 * with the checkout locked: so a paid order is recorded once, whatever
 * arrives twice, and its voucher is asked for once.
 */
import { queries } from '@studio/db';
import type { CommandContext } from '../../kernel/index.ts';
import type { CheckoutFacts } from '../../payments/domain/events.ts';

type Checkout = NonNullable<Awaited<ReturnType<typeof queries.payments.lockCheckout>>>;

export async function settleVoucherOrder(
  ctx: CommandContext,
  checkout: Checkout,
  facts: CheckoutFacts,
): Promise<'voucher_order_paid' | 'already_recorded' | 'amount_differs' | 'not_ours'> {
  if (checkout.status === 'paid') return 'already_recorded';
  if (checkout.voucherOrderId === null) return 'not_ours';
  const order = await queries.vouchers.lockOrder(ctx.tx, checkout.voucherOrderId);
  if (order === undefined) return 'not_ours';
  if (order.status === 'paid') return 'already_recorded';
  // A voucher is worth what was bought: a session that captured another amount issues none.
  if (facts.amountTotal !== order.priceMinor || facts.currency !== order.currency) {
    await queries.payments.setCheckoutStatus(
      ctx.tx,
      checkout.id,
      { status: 'failed', failure: 'amount_differs' },
      ctx.now,
    );
    return 'amount_differs';
  }
  await queries.payments.setCheckoutStatus(
    ctx.tx,
    checkout.id,
    { status: 'paid', sessionId: facts.sessionId, paymentIntentId: facts.paymentIntentId },
    ctx.now,
  );
  await queries.vouchers.setOrderStatus(ctx.tx, order.id, 'paid', ctx.now);
  ctx.entity('voucher-order', order.id);
  await ctx.emit('voucher/order.paid', { studioId: ctx.studioId, orderId: order.id });
  return 'voucher_order_paid';
}

/** The money of a voucher order went back: the voucher is void and the order refunded. */
export async function refundVoucherOrder(ctx: CommandContext, orderId: string): Promise<void> {
  const voucher = await queries.vouchers.voucherOfOrder(ctx.tx, orderId);
  if (voucher !== undefined) await queries.vouchers.voidVoucher(ctx.tx, voucher.id, ctx.now);
  await queries.vouchers.setOrderStatus(ctx.tx, orderId, 'refunded');
  ctx.entity('voucher-order', orderId);
}
