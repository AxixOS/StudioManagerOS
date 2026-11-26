import { commands, parseEvent } from '@studio/core';
import { refundFactsOf } from '@studio/core/payments';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs, type Deps } from './account.ts';
import { act, keep } from './events.ts';
import { createRefund, StripeRefused } from './stripe-calls.ts';

/**
 * A person approved a refund (ADR 0051): Stripe is asked for it on the
 * studio's account, with the refund's key, so a retry never gives back twice.
 * Stripe's answer goes through the same two steps as an event, so a refund
 * that succeeded at once is settled at once, and the webhook's event about it
 * later changes nothing.
 */
export async function giveBack(c: Deps, studioId: string, refundId: string): Promise<string> {
  const actor = asJobs(studioId);
  const refund = await runAsJobs(c.kernel.run(commands.refund.load, { refundId }, actor));
  if (refund.status !== 'requested') return 'skipped';
  const fail = async (failure: 'stripe_unavailable' | 'stripe_refused' | 'payment_unknown') => {
    await runAsJobs(c.kernel.run(commands.refund.recordFailure, { refundId, failure }, actor));
    return failure;
  };
  if (refund.accountId === null || refund.paymentIntentId === null) return fail('payment_unknown');
  if (c.stripe === null) return fail('stripe_unavailable');
  let answer: unknown;
  try {
    answer = await createRefund(c.stripeFetch, c.stripe, {
      accountId: refund.accountId,
      paymentIntentId: refund.paymentIntentId,
      amountMinor: refund.amountMinor,
      refundId,
      idempotencyKey: refund.idempotencyKey,
    });
  } catch (error) {
    if (error instanceof StripeRefused) return fail('stripe_refused');
    throw error;
  }
  const facts = refundFactsOf(answer);
  if (facts === undefined) return fail('stripe_refused');
  const kept = await keep(c, studioId, {
    accountId: refund.accountId,
    eventId: `refund:${facts.refundId}:${facts.status}`,
    type: 'refund.created',
    facts: { ...facts, refundRowId: facts.refundRowId ?? refundId },
  });
  return kept === undefined ? 'kept_before' : act(c, studioId, kept);
}

export const paymentsRefund = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'payments.refund',
      name: 'Ask Stripe for a refund a person approved',
      triggers: [{ event: 'payment/refund.approved' }],
      retries: 3,
      idempotency: 'event.data.refundId',
      concurrency: [{ key: 'event.data.studioId', limit: 1 }],
    },
    async ({ event, step }) => {
      const { studioId, refundId } = parseEvent('payment/refund.approved', event.data);
      return step.run('give the money back', () => giveBack(c, studioId, refundId));
    },
  );
