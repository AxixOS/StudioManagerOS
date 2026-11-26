import { commands, parseEvent } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import type { Container } from '../../container.ts';
import {
  createAccount,
  createOnboardingLink,
  retrieveAccount,
  StripeRefused,
} from './stripe-calls.ts';

/**
 * A studio's own Stripe account (ADR 0051). The job decides nothing: it loads
 * what the command layer says, makes the call, and records the answer through
 * another command, or a code for why there was none.
 */
export type Deps = Pick<Container, 'kernel' | 'env' | 'stripe' | 'stripeFetch'>;

export const asJobs = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

/** Runs a command the jobs app may run, and hands back its output. */
export async function runAsJobs<Output>(
  work: Promise<{ status: 'done'; output: Output } | { status: 'proposed' }>,
): Promise<Output> {
  const result = await work;
  if (result.status !== 'done') throw new Error('A job’s command must not need approval.');
  return result.output;
}

async function failed(c: Deps, studioId: string, error: unknown): Promise<'failed'> {
  if (!(error instanceof StripeRefused)) throw error;
  await runAsJobs(
    c.kernel.run(commands.payments.recordFailure, { failure: error.code }, asJobs(studioId)),
  );
  return 'failed';
}

/** Creates the account if the studio has none, then the link to onboard it. */
export async function prepareOnboarding(c: Deps, studioId: string): Promise<'ready' | 'failed'> {
  const { account, studio } = await runAsJobs(
    c.kernel.run(commands.payments.account, {}, asJobs(studioId)),
  );
  if (account === null) return 'failed';
  if (c.stripe === null) {
    await runAsJobs(
      c.kernel.run(
        commands.payments.recordFailure,
        { failure: 'stripe_unavailable' },
        asJobs(studioId),
      ),
    );
    return 'failed';
  }
  try {
    let accountId = account.accountId;
    if (accountId === null) {
      const made = await createAccount(c.stripeFetch, c.stripe, { id: studioId, ...studio });
      accountId = made.id;
      await runAsJobs(
        c.kernel.run(
          commands.payments.recordAccount,
          {
            accountId,
            state: { cardPayments: made.cardPayments, requirementsDue: made.requirementsDue },
          },
          asJobs(studioId),
        ),
      );
    }
    // Back to the admin's payment page; a link that expired asks for a new one there.
    const page = `${c.env.APP_URL}/studio/${studio.slug}/invoices/payments`;
    const link = await createOnboardingLink(c.stripeFetch, c.stripe, {
      accountId,
      returnUrl: `${page}/back`,
      refreshUrl: `${page}/connect`,
    });
    await runAsJobs(c.kernel.run(commands.payments.recordAccount, { link }, asJobs(studioId)));
    return 'ready';
  } catch (error) {
    return failed(c, studioId, error);
  }
}

/** Reads from Stripe whether the account can take cards now, and records it. */
export async function checkAccount(
  c: Deps,
  studioId: string,
): Promise<'checked' | 'failed' | 'none'> {
  const { account } = await runAsJobs(
    c.kernel.run(commands.payments.account, {}, asJobs(studioId)),
  );
  if (account?.accountId == null) return 'none';
  if (c.stripe === null) return 'failed';
  try {
    const state = await retrieveAccount(c.stripeFetch, c.stripe, account.accountId);
    await runAsJobs(
      c.kernel.run(
        commands.payments.recordAccount,
        { state: { cardPayments: state.cardPayments, requirementsDue: state.requirementsDue } },
        asJobs(studioId),
      ),
    );
    return 'checked';
  } catch (error) {
    return failed(c, studioId, error);
  }
}

export const paymentsOnboarding = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'payments.onboarding',
      name: 'Prepare a studio’s Stripe onboarding',
      triggers: [{ event: 'payments/onboarding.requested' }],
      retries: 3,
      // Each request once: asking again is a new event.
      idempotency: 'event.data.studioId + "-" + event.id',
      concurrency: [{ key: 'event.data.studioId', limit: 1 }],
    },
    async ({ event, step }) => {
      const { studioId } = parseEvent('payments/onboarding.requested', event.data);
      return step.run('create the account and its link', () => prepareOnboarding(c, studioId));
    },
  );

export const paymentsCheck = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'payments.check',
      name: 'Read whether a studio’s Stripe account can take cards',
      triggers: [{ event: 'payments/account.check-requested' }],
      retries: 3,
      idempotency: 'event.data.studioId + "-" + event.id',
      concurrency: [{ key: 'event.data.studioId', limit: 1 }],
    },
    async ({ event, step }) => {
      const { studioId } = parseEvent('payments/account.check-requested', event.data);
      return step.run('read the account', () => checkAccount(c, studioId));
    },
  );
