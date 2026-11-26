import { commands } from '@studio/core';
import { sessionFacts } from '@studio/core/payments';
import type { Container } from '../../container.ts';
import { asJobs, checkAccount, runAsJobs, type Deps } from './account.ts';
import { act, keep } from './events.ts';
import { retrieveSession, StripeRefused } from './stripe-calls.ts';

/**
 * The net under the webhook (ADRs 0009, 0051). Every fifteen minutes each
 * studio with an account is looked at: an account that cannot take cards yet
 * is read again, and every checkout open for a while is asked about. What
 * Stripe says goes through the same two steps as an event, so a webhook that
 * never came still ends in exactly one payment, and one that comes later
 * changes nothing.
 */
export async function reconcileStudio(
  c: Deps,
  studioId: string,
): Promise<{ asked: number; settled: number }> {
  const actor = asJobs(studioId);
  const { account } = await runAsJobs(c.kernel.run(commands.payments.account, {}, actor));
  if (account !== null && account.cardPayments !== 'active') await checkAccount(c, studioId);
  const { accountId, checkouts } = await runAsJobs(
    c.kernel.run(commands.checkout.toReconcile, {}, actor),
  );
  if (accountId === null || c.stripe === null) return { asked: 0, settled: 0 };
  let settled = 0;
  for (const { sessionId } of checkouts) {
    let facts;
    try {
      facts = sessionFacts(await retrieveSession(c.stripeFetch, c.stripe, accountId, sessionId));
    } catch (error) {
      if (error instanceof StripeRefused) continue;
      throw error;
    }
    // Still open, or not one of ours: nothing to record yet.
    if (facts === undefined || facts.status === 'open') continue;
    const kept = await keep(c, studioId, {
      accountId,
      eventId: `reconcile:${sessionId}:${facts.status}:${facts.paymentStatus}`,
      type: 'checkout.session.reconciled',
      facts,
    });
    if (kept !== undefined && (await act(c, studioId, kept)) === 'payment_recorded') settled += 1;
  }
  return { asked: checkouts.length, settled };
}

/** Every studio with an account, each on its own: one that fails does not hold up the rest. */
export async function reconcileAll(
  c: Deps & Pick<Container, 'db'>,
): Promise<{ studios: number; settled: number; failed: number }> {
  let settled = 0;
  let failed = 0;
  const scopes = await c.db.stripeConnectedScopes();
  for (const studioId of scopes) {
    try {
      settled += (await reconcileStudio(c, studioId)).settled;
    } catch {
      failed += 1;
    }
  }
  return { studios: scopes.length, settled, failed };
}

export const paymentsReconcile = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'payments.reconcile',
      name: 'Ask Stripe about every checkout left open',
      triggers: [{ cron: '*/15 * * * *' }],
      retries: 2,
      // Never two at once.
      concurrency: { limit: 1 },
    },
    async () => reconcileAll(c),
  );
