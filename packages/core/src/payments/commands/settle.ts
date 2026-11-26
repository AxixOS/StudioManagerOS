/**
 * What an answer from Stripe changes here (ADRs 0009, 0051), whether it came
 * by the webhook, from the reconciliation or as the answer to a refund call:
 *
 * - a paid session becomes one payment of the amount it captured, once,
 *   whatever arrives twice;
 * - a session that ended unpaid closes its checkout;
 * - a refund that succeeded is settled, and a credit note for the same amount
 *   is issued under the approval the refund was given.
 *
 * Every fact is held against what was asked here: the studio, the invoice,
 * the checkout, the currency. Something that does not fit changes nothing and
 * says why, as a code.
 */
import { queries } from '@studio/db';
import { CommandError, type CommandContext } from '../../kernel/index.ts';
import { issueDraft, startCreditNote } from '../../invoicing/commands/issue.ts';
import type { CheckoutFacts, RefundFacts } from '../domain/events.ts';
import { REFUND_LINE, refundLines } from '../domain/refund.ts';
import { todayFor } from './ledger.ts';
import { refundVoucherOrder, settleVoucherOrder } from '../../vouchers/commands/paid.ts';
import { settlePrintOrder } from '../../prints/commands/paid.ts';

export const OUTCOMES = [
  'payment_recorded',
  'already_recorded',
  'not_ours',
  'currency_differs',
  'checkout_expired',
  'payment_failed',
  'nothing_to_do',
  'refund_settled',
  'refund_settled_without_credit_note',
  'refund_pending',
  'refund_failed',
  'amount_differs',
  'voucher_order_paid',
  'print_order_paid',
] as const;
export type Outcome = (typeof OUTCOMES)[number];

export async function settleCheckout(
  ctx: CommandContext,
  facts: CheckoutFacts,
  type: string,
): Promise<Outcome> {
  if (facts.studioId !== ctx.studioId) return 'not_ours';
  const checkout = await queries.payments.lockCheckout(ctx.tx, facts.checkoutId);
  if (
    checkout === undefined ||
    checkout.documentId !== facts.documentId ||
    checkout.voucherOrderId !== facts.voucherOrderId ||
    checkout.printOrderId !== facts.printOrderId ||
    (checkout.sessionId !== null && checkout.sessionId !== facts.sessionId)
  ) {
    return 'not_ours';
  }
  if (facts.status === 'complete' && facts.paymentStatus === 'paid' && facts.amountTotal > 0) {
    // A voucher order is paid into no invoice: its voucher is issued instead (ADR 0052).
    if (checkout.voucherOrderId !== null) return settleVoucherOrder(ctx, checkout, facts);
    // A print order is paid into no invoice either: it is placed at the lab instead (ADR 0055).
    if (checkout.printOrderId !== null) return settlePrintOrder(ctx, checkout, facts);
    const documentId = checkout.documentId;
    if (documentId === null) return 'not_ours';
    if (
      checkout.paymentId !== null ||
      (await queries.payments.paymentForSession(ctx.tx, facts.sessionId)) !== undefined
    ) {
      return 'already_recorded';
    }
    if (facts.currency !== checkout.currency) {
      await queries.payments.setCheckoutStatus(
        ctx.tx,
        checkout.id,
        { status: 'failed', failure: 'currency_differs' },
        ctx.now,
      );
      return 'currency_differs';
    }
    // The amount the session captured, never the invoice's total.
    const payment = await queries.invoicing.insertPayment(ctx.tx, {
      studioId: ctx.studioId,
      documentId,
      amountMinor: facts.amountTotal,
      currency: facts.currency,
      source: 'stripe',
      method: 'card',
      reference: facts.sessionId,
      receivedOn: await todayFor(ctx.tx, ctx.studioId, ctx.now),
      recordedBy: 'stripe',
    });
    await queries.payments.setCheckoutStatus(
      ctx.tx,
      checkout.id,
      {
        status: 'paid',
        sessionId: facts.sessionId,
        paymentId: payment.id,
        paymentIntentId: facts.paymentIntentId,
      },
      ctx.now,
    );
    ctx.entity('payment', payment.id);
    await ctx.emit('payment/received', { studioId: ctx.studioId, paymentId: payment.id });
    return 'payment_recorded';
  }
  if (checkout.status === 'paid') return 'already_recorded';
  if (facts.status === 'expired') {
    await queries.payments.setCheckoutStatus(ctx.tx, checkout.id, { status: 'expired' }, ctx.now);
    return 'checkout_expired';
  }
  if (type === 'checkout.session.async_payment_failed') {
    await queries.payments.setCheckoutStatus(
      ctx.tx,
      checkout.id,
      { status: 'failed', failure: 'payment_failed' },
      ctx.now,
    );
    return 'payment_failed';
  }
  return 'nothing_to_do';
}

const dayFor = (locale: 'de' | 'en', day: string): string =>
  new Intl.DateTimeFormat(locale === 'de' ? 'de-AT' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

/** The credit note of a settled refund, issued; `undefined` when it cannot be, and stays to be done by hand. */
async function creditNoteFor(
  ctx: CommandContext,
  refund: queries.payments.Refund,
): Promise<string | undefined> {
  if (refund.documentId === null || refund.paymentId === null) return undefined;
  const invoice = await queries.invoicing.findDocument(ctx.tx, refund.documentId);
  const payment = await queries.payments.findPayment(ctx.tx, refund.paymentId);
  if (invoice === undefined || payment === undefined) return undefined;
  // Checked before anything is written: more than is left would be refused at issuing.
  const left = invoice.grossMinor - (await queries.invoicing.creditedOn(ctx.tx, invoice.id));
  if (refund.amountMinor > left) return undefined;
  const locale = invoice.locale === 'de' ? 'de' : 'en';
  const lines = refundLines(
    {
      lines: await queries.invoicing.linesOf(ctx.tx, invoice.id),
      discountMinor: invoice.discountMinor,
      pricesIncludeTax: invoice.pricesIncludeTax,
      taxMode: invoice.taxMode,
    },
    refund.amountMinor,
    REFUND_LINE[locale](dayFor(locale, payment.receivedOn)),
  );
  const draft = await startCreditNote(ctx, invoice.id, lines);
  try {
    await issueDraft(ctx, draft);
  } catch (error) {
    // The studio's details have a gap now: the credit note waits as a draft, to be issued by hand.
    if (error instanceof CommandError) return draft.id;
    throw error;
  }
  return draft.id;
}

export async function settleRefund(ctx: CommandContext, facts: RefundFacts): Promise<Outcome> {
  const refund =
    facts.refundRowId === null
      ? await queries.payments.refundByStripeId(ctx.tx, facts.refundId)
      : await queries.payments.lockRefund(ctx.tx, facts.refundRowId);
  if (refund === undefined) return 'not_ours';
  if (refund.stripeRefundId !== null && refund.stripeRefundId !== facts.refundId) return 'not_ours';
  if (refund.status === 'succeeded' || refund.status === 'failed') return 'already_recorded';

  if (facts.status === 'succeeded') {
    if (facts.amount !== refund.amountMinor || facts.currency !== refund.currency) {
      return 'amount_differs';
    }
    if (refund.voucherOrderId !== null) {
      // A voucher's money back: the voucher is void, and no credit note follows (no invoice was issued).
      await refundVoucherOrder(ctx, refund.voucherOrderId);
      await queries.payments.setRefund(ctx.tx, refund.id, {
        status: 'succeeded',
        stripeRefundId: facts.refundId,
        settledAt: ctx.now,
      });
      ctx.entity('refund', refund.id);
      return 'refund_settled';
    }
    const creditNoteId = await creditNoteFor(ctx, refund);
    await queries.payments.setRefund(ctx.tx, refund.id, {
      status: 'succeeded',
      stripeRefundId: facts.refundId,
      ...(creditNoteId === undefined
        ? { failure: 'credit_note_by_hand' }
        : { creditNoteId, failure: null }),
      settledAt: ctx.now,
    });
    ctx.entity('refund', refund.id);
    return creditNoteId === undefined ? 'refund_settled_without_credit_note' : 'refund_settled';
  }
  if (facts.status === 'failed' || facts.status === 'canceled') {
    await queries.payments.setRefund(ctx.tx, refund.id, {
      status: 'failed',
      stripeRefundId: facts.refundId,
      failure: `stripe_${facts.status}`,
    });
    return 'refund_failed';
  }
  await queries.payments.setRefund(ctx.tx, refund.id, {
    status: 'pending',
    stripeRefundId: facts.refundId,
  });
  return 'refund_pending';
}
