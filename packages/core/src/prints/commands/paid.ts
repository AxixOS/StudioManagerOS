/**
 * A print order Stripe says is paid (ADR 0055). Called from the one place a
 * Stripe answer changes anything (`payments/settle.ts`), with the checkout
 * locked: so a paid order is recorded once, whatever arrives twice, and is
 * asked to be placed once.
 */
import { queries } from '@studio/db';
import { uuidv7, type CommandContext } from '../../kernel/index.ts';
import type { CheckoutFacts } from '../../payments/domain/events.ts';

type Checkout = NonNullable<Awaited<ReturnType<typeof queries.payments.lockCheckout>>>;

export async function settlePrintOrder(
  ctx: CommandContext,
  checkout: Checkout,
  facts: CheckoutFacts,
): Promise<'print_order_paid' | 'already_recorded' | 'amount_differs' | 'not_ours'> {
  if (checkout.status === 'paid') return 'already_recorded';
  if (checkout.printOrderId === null) return 'not_ours';
  const order = await queries.prints.lockPrintOrder(ctx.tx, checkout.printOrderId);
  if (order === undefined) return 'not_ours';
  if (order.status !== 'awaiting_payment') return 'already_recorded';
  // A print is placed for what was paid: a session that captured another amount places nothing.
  if (facts.amountTotal !== order.totalMinor || facts.currency !== order.currency) {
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
  await queries.prints.setPrintOrder(
    ctx.tx,
    order.id,
    { status: 'paid', paidAt: ctx.now },
    ctx.now,
  );
  ctx.entity('print-order', order.id);
  await ctx.emit('print/order.paid', {
    studioId: ctx.studioId,
    orderId: order.id,
    attemptId: uuidv7(ctx.now),
  });
  return 'print_order_paid';
}
