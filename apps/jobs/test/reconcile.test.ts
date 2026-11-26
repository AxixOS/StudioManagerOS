/**
 * The net under the webhook (ADR 0051), against the stand-in for Stripe: a
 * card is paid while the stand-in holds its webhooks back, and the
 * reconciliation finds the payment by asking Stripe about the open checkout,
 * through the same two steps as an event. Asking again keeps nothing twice.
 * The commands are stood in for; what they decide is tested in core.
 */
import { localDev } from '@studio/config/env';
import { commands } from '@studio/core';
import type { Kernel } from '@studio/core/kernel';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureSites, type FixtureSites } from '../local/fixtures/server.ts';
import { fetchOnThisMachine } from '../src/functions/booking/google-calls.ts';
import { reconcileStudio } from '../src/functions/payments/reconcile.ts';
import {
  createAccount,
  createOnboardingLink,
  createSession,
  type StripeConfig,
} from '../src/functions/payments/stripe-calls.ts';

const STUDIO = '01890000-0000-7000-8000-00000000001a';
const DOCUMENT = '01890000-0000-7000-8000-00000000001b';
const CHECKOUT = '01890000-0000-7000-8000-00000000001c';

let fixtures: FixtureSites;
let stripe: StripeConfig;
let account = '';
let session = '';

const post = (url: string, form: Record<string, string> = {}) =>
  fetchOnThisMachine(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });

beforeAll(async () => {
  // Nowhere to deliver to: every event the stand-in sends is lost, as a missed webhook is.
  fixtures = await startFixtureSites({ stripeWebhookUrl: 'http://127.0.0.1:9/nowhere' });
  stripe = {
    baseUrl: fixtures.env.STRIPE_API_URL,
    secretKey: localDev.stripe.secretKey,
    webhookSecret: localDev.stripe.webhookSecret,
  };
  account = (
    await createAccount(fetchOnThisMachine, stripe, {
      id: STUDIO,
      name: 'Lichtwerk Fotostudio',
      country: 'AT',
      currency: 'EUR',
      locale: 'de',
    })
  ).id;
  const link = await createOnboardingLink(fetchOnThisMachine, stripe, {
    accountId: account,
    returnUrl: 'http://localhost:3000/back',
    refreshUrl: 'http://localhost:3000/again',
  });
  await post(link.url);
  const made = await createSession(fetchOnThisMachine, stripe, {
    accountId: account,
    amountMinor: 18_000,
    currency: 'EUR',
    name: 'Rechnung 2026-0001',
    successUrl: 'http://lichtwerk.localhost:3000/_invoice/x',
    cancelUrl: 'http://lichtwerk.localhost:3000/_invoice/x',
    locale: 'de',
    feeMinor: 0,
    expiresAt: new Date(Date.now() + 3_600_000),
    metadata: { studio_id: STUDIO, document_id: DOCUMENT, checkout_id: CHECKOUT },
    idempotencyKey: `checkout:${CHECKOUT}`,
  });
  session = made.id;
  await post(made.url, { card: '4242 4242 4242 4242' });
});

afterAll(async () => {
  await fixtures.stop();
});

/** The commands as the reconciliation calls them, keeping what it hands them. */
function standIns() {
  const keptIds = new Set<string>();
  const kept: { eventId: string; facts: Record<string, unknown> }[] = [];
  const acted: string[] = [];
  const kernel = {
    run(command: unknown, input: Record<string, unknown>) {
      const done = (output: unknown) => Promise.resolve({ status: 'done', output });
      if (command === commands.payments.account) {
        return done({
          account: { accountId: account, linkRequested: false, cardPayments: 'active' },
          studio: {},
        });
      }
      if (command === commands.checkout.toReconcile) {
        return done({
          accountId: account,
          checkouts: [{ checkoutId: CHECKOUT, sessionId: session }],
        });
      }
      if (command === commands.stripe.recordEvent) {
        const eventId = input.eventId as string;
        if (keptIds.has(eventId)) return done({ kept: false, id: null });
        keptIds.add(eventId);
        kept.push({ eventId, facts: input.facts as Record<string, unknown> });
        return done({ kept: true, id: CHECKOUT });
      }
      if (command === commands.stripe.processEvent) {
        acted.push(input.eventId as string);
        return done({ outcome: 'payment_recorded', repeated: false });
      }
      throw new Error('A command the reconciliation does not call.');
    },
  } as unknown as Kernel;
  return { kernel, kept, acted };
}

describe('the reconciliation', () => {
  it('finds a payment whose event never arrived, and keeps it once', async () => {
    const { kernel, kept, acted } = standIns();
    const deps = { kernel, env: {} as never, stripe, stripeFetch: fetchOnThisMachine };
    expect(await reconcileStudio(deps, STUDIO)).toEqual({ asked: 1, settled: 1 });
    expect(kept).toEqual([
      {
        eventId: `reconcile:${session}:complete:paid`,
        facts: expect.objectContaining({ amountTotal: 18_000, checkoutId: CHECKOUT }) as unknown,
      },
    ]);
    expect(acted).toHaveLength(1);
    // Asked again, the same answer is not kept twice.
    expect(await reconcileStudio(deps, STUDIO)).toEqual({ asked: 1, settled: 0 });
    expect(kept).toHaveLength(1);
  });
});
