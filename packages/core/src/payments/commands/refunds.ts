/**
 * Money given back through Stripe (ADR 0051). A refund is a `charge`: a person
 * approves it, for at most what is left of a card payment and at most what a
 * credit note may still take off the invoice. Approved, it is recorded and the
 * jobs app asks Stripe for it; when Stripe says it succeeded, the credit note
 * for the same amount is issued under the same approval (`settle.ts`).
 */
import { queries, REFUND_STATUSES, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { refundKey } from '../domain/checkout.ts';

/** A card payment that can be refunded, and how much of it is left. */
async function refundable(tx: StudioTx, paymentId: string) {
  const payment = await queries.payments.findPayment(tx, paymentId);
  if (payment === undefined || payment.source !== 'stripe' || payment.reversedAt !== null) {
    throw new CommandError('not_found', 'payment');
  }
  const invoice = await queries.invoicing.findDocument(tx, payment.documentId);
  if (invoice?.number == null) throw new CommandError('not_found', 'invoice');
  const left = payment.amountMinor - (await queries.payments.refundedOf(tx, payment.id));
  const creditLeft = invoice.grossMinor - (await queries.invoicing.creditedOn(tx, invoice.id));
  return { payment, invoice, most: Math.min(left, creditLeft) };
}

const input = z.strictObject({
  paymentId: z.uuid(),
  amountMinor: z.int().min(1, 'too_small').max(1_000_000_000, 'too_big'),
});

export const paymentRefund = defineCommand({
  name: 'payment.refund',
  summary:
    'Give money back to a client for a card payment, through Stripe; a credit note for the same amount follows.',
  input,
  output: z.strictObject({ refundId: z.uuid() }),
  permission: 'payments:refund',
  effect: 'charge',
  async preview(ctx, { paymentId, amountMinor }) {
    const { payment, invoice, most } = await refundable(ctx.tx, paymentId);
    if (amountMinor > most) {
      throw new CommandError('invalid_input', 'refund_too_high', [
        { path: 'amountMinor', code: 'refund_too_high' },
      ]);
    }
    return {
      facts: [
        { key: 'invoice', value: invoice.number ?? '' },
        { key: 'payment', value: `${String(payment.amountMinor)} ${payment.currency}` },
        { key: 'refund', value: `${String(amountMinor)} ${payment.currency}` },
      ],
    };
  },
  async handler(ctx, { paymentId, amountMinor }) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    // Two refunds of one payment take turns, so together they never pass what was paid.
    const payment = await queries.payments.findPayment(ctx.tx, paymentId);
    if (payment === undefined) throw new CommandError('not_found', 'payment');
    await queries.payments.lockDocument(ctx.tx, payment.documentId);
    const { most } = await refundable(ctx.tx, paymentId);
    if (amountMinor > most) {
      throw new CommandError('invalid_input', 'refund_too_high', [
        { path: 'amountMinor', code: 'refund_too_high' },
      ]);
    }
    const refund = await queries.payments.insertRefund(ctx.tx, {
      studioId: ctx.studioId,
      paymentId,
      documentId: payment.documentId,
      amountMinor,
      currency: payment.currency,
      approvalId: ctx.approvalId,
      requestedBy: actorId(ctx.actor),
    });
    ctx.entity('refund', refund.id);
    await ctx.emit('payment/refund.approved', { studioId: ctx.studioId, refundId: refund.id });
    return { refundId: refund.id };
  },
});

export const refundLoad = defineCommand({
  name: 'refund.load',
  summary:
    'Load what the jobs app asks Stripe for a refund with: the account, the payment, the amount.',
  input: z.strictObject({ refundId: z.uuid() }),
  output: z.strictObject({
    status: z.enum(REFUND_STATUSES),
    accountId: z.string().nullable(),
    paymentIntentId: z.string().nullable(),
    amountMinor: z.int(),
    idempotencyKey: z.string(),
  }),
  permission: 'payments:sync',
  effect: 'read',
  async handler(ctx, { refundId }) {
    const refund = await queries.payments.lockRefund(ctx.tx, refundId);
    if (refund === undefined) throw new CommandError('not_found', 'refund');
    const account = await queries.payments.findStripeAccount(ctx.tx);
    // A refund gives back an invoice's payment, or a voucher order (ADR 0052).
    const checkout =
      refund.paymentId !== null
        ? await queries.payments.checkoutOfPayment(ctx.tx, refund.paymentId)
        : refund.voucherOrderId !== null
          ? await queries.payments.paidCheckoutOfVoucherOrder(ctx.tx, refund.voucherOrderId)
          : undefined;
    return {
      status: refund.status,
      accountId: account?.accountId ?? null,
      paymentIntentId: checkout?.paymentIntentId ?? null,
      amountMinor: refund.amountMinor,
      idempotencyKey: refundKey(refund.id),
    };
  },
});

export const refundRecordFailure = defineCommand({
  name: 'refund.record-failure',
  summary:
    'Record that Stripe would not make a refund, with a code that says why. Nothing is issued.',
  input: z.strictObject({
    refundId: z.uuid(),
    failure: z.enum(['stripe_unavailable', 'stripe_refused', 'payment_unknown']),
  }),
  output: z.strictObject({ recorded: z.literal(true) }),
  permission: 'payments:sync',
  effect: 'write',
  async handler(ctx, input) {
    const refund = await queries.payments.lockRefund(ctx.tx, input.refundId);
    if (refund?.status === 'requested') {
      await queries.payments.setRefund(ctx.tx, refund.id, {
        status: 'failed',
        failure: input.failure,
      });
    }
    ctx.entity('refund', input.refundId);
    return { recorded: true as const };
  },
});
