import { commands, parseEvent } from '@studio/core';
import { unseal } from '@studio/core/booking';
import { SESSION_LIFETIME_SECONDS } from '@studio/core/payments';
import { orderPageRef, VOUCHER_PAGE_PREFIX } from '@studio/core/vouchers';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs, type Deps } from './account.ts';
import { createSession, StripeRefused } from './stripe-calls.ts';

/** What the site seals the client's way back in with (ADR 0051). Only this app opens it. */
export const RETURN_PURPOSE = 'checkout-return';

/**
 * A client pressed "Pay": the Checkout Session is made on the studio's own
 * account for the amount the command recorded, with the checkout's key, so a
 * retry gets the same session back. The client's page waits for it.
 */
export async function makeSession(
  c: Deps,
  studioId: string,
  checkoutId: string,
  now: Date = new Date(),
): Promise<'open' | 'failed' | 'skipped'> {
  const actor = asJobs(studioId);
  const fail = async (
    failure: 'stripe_unavailable' | 'stripe_refused' | 'payments_unavailable',
  ): Promise<'failed'> => {
    await runAsJobs(c.kernel.run(commands.checkout.recordFailure, { checkoutId, failure }, actor));
    return 'failed';
  };
  const checkout = await runAsJobs(c.kernel.run(commands.checkout.load, { checkoutId }, actor));
  if (checkout.status !== 'requested') return 'skipped';
  if (checkout.accountId === null) return fail('payments_unavailable');
  if (c.stripe === null) return fail('stripe_unavailable');
  // The client's link, sealed by the site: where Stripe sends them back to.
  const back = unseal(c.env.AUTH_SECRET, checkout.sealedReturn, RETURN_PURPOSE);
  if (back === undefined || !URL.canParse(back)) return fail('stripe_refused');
  try {
    const session = await createSession(c.stripeFetch, c.stripe, {
      accountId: checkout.accountId,
      amountMinor: checkout.amountMinor,
      currency: checkout.currency,
      name: checkout.item,
      // An invoice's link comes back to itself; a voucher order to its own page (ADR 0052);
      // a print order to its page in the portal, where only its viewer can open it (ADR 0055).
      successUrl:
        checkout.printOrderId !== null
          ? `${new URL(back).origin}/_portal/prints/${checkout.printOrderId}?paid=1`
          : checkout.voucherOrderId === null
            ? `${back}?paid=${checkoutId}`
            : `${new URL(back).origin}${VOUCHER_PAGE_PREFIX}${orderPageRef(c.env.AUTH_SECRET, checkoutId)}?paid=1`,
      cancelUrl: back,
      locale: checkout.locale,
      feeMinor: checkout.feeMinor,
      expiresAt: new Date(now.getTime() + SESSION_LIFETIME_SECONDS * 1000 - 60_000),
      metadata: {
        studio_id: studioId,
        checkout_id: checkoutId,
        // The invoice it pays, the voucher order (ADR 0052) or the print order (ADR 0055): one.
        ...(checkout.documentId === null ? {} : { document_id: checkout.documentId }),
        ...(checkout.voucherOrderId === null ? {} : { voucher_order_id: checkout.voucherOrderId }),
        ...(checkout.printOrderId === null ? {} : { print_order_id: checkout.printOrderId }),
      },
      idempotencyKey: checkout.idempotencyKey,
    });
    await runAsJobs(
      c.kernel.run(
        commands.checkout.recordSession,
        { checkoutId, sessionId: session.id, url: session.url, expiresAt: session.expiresAt },
        actor,
      ),
    );
    return 'open';
  } catch (error) {
    if (error instanceof StripeRefused) return fail('stripe_refused');
    throw error;
  }
}

export const paymentsCheckout = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'payments.checkout',
      name: 'Make the Checkout Session a client asked for',
      triggers: [{ event: 'payments/checkout.requested' }],
      retries: 3,
      idempotency: 'event.data.checkoutId',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event, step }) => {
      const { studioId, checkoutId } = parseEvent('payments/checkout.requested', event.data);
      return step.run('make the session', () => makeSession(c, studioId, checkoutId));
    },
  );
