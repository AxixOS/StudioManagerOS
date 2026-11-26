/**
 * The jobs app's side of payments (ADR 0051), against the stand-in for Stripe:
 * the calls read what the stand-in answers in Stripe's shapes, a card paid on
 * its page arrives as a signed event at the webhook, and the webhook keeps
 * only what is signed, readable and on an account somebody here has. What the
 * commands decide is tested against Postgres in core.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { localDev } from '@studio/config/env';
import { commands } from '@studio/core';
import type { Kernel } from '@studio/core/kernel';
import { refundFactsOf, sessionFacts, signatureHeader } from '@studio/core/payments';
import type { Database } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureSites, type FixtureSites } from '../local/fixtures/server.ts';
import { fetchOnThisMachine } from '../src/functions/booking/google-calls.ts';
import {
  createAccount,
  createOnboardingLink,
  createRefund,
  createSession,
  retrieveAccount,
  retrieveSession,
  type StripeConfig,
} from '../src/functions/payments/stripe-calls.ts';
import { receiveStripeEvent, type WebhookAnswer } from '../src/functions/payments/webhook.ts';

const STUDIO = '01890000-0000-7000-8000-00000000000a';
const DOCUMENT = '01890000-0000-7000-8000-00000000000b';
const CHECKOUT = '01890000-0000-7000-8000-00000000000c';

let fixtures: FixtureSites;
let receiver: Server;
let stripe: StripeConfig;
let account = '';
const kept: unknown[] = [];
const answers: WebhookAnswer[] = [];

/** A kernel that keeps what the webhook hands it, and nothing more. */
const kernel = {
  run(command: unknown, input: unknown) {
    if (command !== commands.stripe.recordEvent) throw new Error('Only keeping is expected here.');
    kept.push(input);
    return Promise.resolve({ status: 'done', output: { kept: true, id: CHECKOUT } });
  },
} as unknown as Kernel;
const db = {
  studioForStripeAccount: (id: string) => Promise.resolve(id === account ? STUDIO : undefined),
} as unknown as Database;

const webhook = (body: string, signature: string | undefined) =>
  receiveStripeEvent({ kernel, db, stripe }, body, signature);

beforeAll(async () => {
  // The webhook as the jobs app serves it, so the stand-in has somewhere to post its events.
  receiver = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      void webhook(body, request.headers['stripe-signature'] as string | undefined).then((a) => {
        answers.push(a);
        response.writeHead(a.status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(a.body));
      });
    });
  });
  await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve));
  const { port } = receiver.address() as AddressInfo;
  fixtures = await startFixtureSites({
    stripeWebhookUrl: `http://127.0.0.1:${String(port)}/webhooks/stripe`,
  });
  stripe = {
    baseUrl: fixtures.env.STRIPE_API_URL,
    secretKey: localDev.stripe.secretKey,
    webhookSecret: localDev.stripe.webhookSecret,
  };
});

afterAll(async () => {
  await fixtures.stop();
  await new Promise<void>((resolve) =>
    receiver.close(() => {
      resolve();
    }),
  );
});

const submit = (url: string, form: Record<string, string>) =>
  fetchOnThisMachine(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });

describe('a studio’s account at the stand-in', () => {
  it('is made, onboarded on its page, and then takes cards', async () => {
    const made = await createAccount(fetchOnThisMachine, stripe, {
      id: STUDIO,
      name: 'Lichtwerk Fotostudio',
      country: 'AT',
      currency: 'EUR',
      locale: 'de',
    });
    account = made.id;
    expect(made).toMatchObject({ cardPayments: 'inactive', requirementsDue: 1 });
    const link = await createOnboardingLink(fetchOnThisMachine, stripe, {
      accountId: account,
      returnUrl: 'http://localhost:3000/studio/x/invoices/payments/back',
      refreshUrl: 'http://localhost:3000/studio/x/invoices/payments/connect',
    });
    const page = await fetchOnThisMachine(link.url, { method: 'GET' });
    expect(await page.text()).toContain('Agree and submit');
    const back = await submit(link.url, { owner: 'Lichtwerk Fotostudio' });
    expect(back.status).toBe(303);
    expect(back.headers.get('location')).toBe(
      'http://localhost:3000/studio/x/invoices/payments/back',
    );
    expect(await retrieveAccount(fetchOnThisMachine, stripe, account)).toMatchObject({
      cardPayments: 'active',
      requirementsDue: 0,
    });
  });

  it('refuses a call with another key', async () => {
    await expect(
      retrieveAccount(fetchOnThisMachine, { ...stripe, secretKey: 'sk_test_another' }, account),
    ).rejects.toThrow('stripe_refused');
  });
});

describe('paying at the stand-in', () => {
  it('declines the declining card, takes the test card, and the event reaches the webhook signed', async () => {
    const session = await createSession(fetchOnThisMachine, stripe, {
      accountId: account,
      amountMinor: 24_000,
      currency: 'EUR',
      name: 'Rechnung 2026-0001',
      successUrl: 'http://lichtwerk.localhost:3000/_invoice/token?paid=1',
      cancelUrl: 'http://lichtwerk.localhost:3000/_invoice/token',
      locale: 'de',
      feeMinor: 0,
      expiresAt: new Date(Date.now() + 3_600_000),
      metadata: { studio_id: STUDIO, document_id: DOCUMENT, checkout_id: CHECKOUT },
      idempotencyKey: `checkout:${CHECKOUT}`,
    });
    // The same key gives the same session back.
    const again = await createSession(fetchOnThisMachine, stripe, {
      accountId: account,
      amountMinor: 99,
      currency: 'EUR',
      name: 'x',
      successUrl: 'http://lichtwerk.localhost:3000/x',
      cancelUrl: 'http://lichtwerk.localhost:3000/x',
      locale: 'de',
      feeMinor: 0,
      expiresAt: new Date(Date.now() + 3_600_000),
      metadata: { studio_id: STUDIO, document_id: DOCUMENT, checkout_id: CHECKOUT },
      idempotencyKey: `checkout:${CHECKOUT}`,
    });
    expect(again.id).toBe(session.id);
    expect(await (await fetchOnThisMachine(session.url, { method: 'GET' })).text()).toContain(
      '€240.00',
    );

    const declined = await submit(session.url, { card: '4000 0000 0000 9995' });
    expect(declined.status).toBe(402);
    expect(kept).toEqual([]);

    const paid = await submit(session.url, {
      card: '4242 4242 4242 4242',
      expiry: '12/30',
      cvc: '123',
    });
    expect(paid.status).toBe(303);
    expect(paid.headers.get('location')).toBe(
      'http://lichtwerk.localhost:3000/_invoice/token?paid=1',
    );
    expect(answers.at(-1)).toEqual({ status: 200, body: { received: true, kept: true } });
    expect(kept).toEqual([
      expect.objectContaining({
        accountId: account,
        type: 'checkout.session.completed',
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- the matcher is typed any by vitest
        facts: expect.objectContaining({
          sessionId: session.id,
          paymentStatus: 'paid',
          amountTotal: 24_000,
          currency: 'EUR',
          checkoutId: CHECKOUT,
        }),
      }),
    ]);

    // The reconciliation reads the same facts from the session itself.
    const facts = sessionFacts(
      await retrieveSession(fetchOnThisMachine, stripe, account, session.id),
    );
    expect(facts).toMatchObject({ status: 'complete', paymentStatus: 'paid', amountTotal: 24_000 });

    // A refund, at most what was paid.
    const intent = facts?.paymentIntentId ?? '';
    const refund = refundFactsOf(
      await createRefund(fetchOnThisMachine, stripe, {
        accountId: account,
        paymentIntentId: intent,
        amountMinor: 4_000,
        refundId: CHECKOUT,
        idempotencyKey: 'refund:one',
      }),
    );
    expect(refund).toMatchObject({ status: 'succeeded', amount: 4_000, refundRowId: CHECKOUT });
    await expect(
      createRefund(fetchOnThisMachine, stripe, {
        accountId: account,
        paymentIntentId: intent,
        amountMinor: 20_001,
        refundId: CHECKOUT,
        idempotencyKey: 'refund:two',
      }),
    ).rejects.toThrow('stripe_refused');
  });
});

describe('the webhook', () => {
  const body = (accountId: string) =>
    JSON.stringify({
      id: 'evt_webhookTest',
      type: 'checkout.session.expired',
      account: accountId,
      data: {
        object: {
          id: 'cs_test_expired',
          object: 'checkout.session',
          status: 'expired',
          payment_status: 'unpaid',
          amount_total: 24_000,
          currency: 'eur',
          payment_intent: null,
          metadata: { studio_id: STUDIO, document_id: DOCUMENT, checkout_id: CHECKOUT },
        },
      },
    });
  const signed = (payload: string, secret: string = localDev.stripe.webhookSecret) =>
    signatureHeader(secret, payload, Math.floor(Date.now() / 1000));

  it('reads nothing that is not signed with the secret', async () => {
    const payload = body(account);
    expect(await webhook(payload, undefined)).toMatchObject({
      status: 400,
      body: { reason: 'missing' },
    });
    expect(await webhook(payload, signed(payload, 'whsec_another'))).toMatchObject({
      status: 400,
      body: { reason: 'mismatch' },
    });
    expect(await webhook(`${payload} `, signed(payload))).toMatchObject({ status: 400 });
  });

  it('answers and drops an event for an account nobody here has', async () => {
    const before = kept.length;
    const payload = body('acct_somebodyElse');
    expect(await webhook(payload, signed(payload))).toEqual({
      status: 200,
      body: { received: true, kept: false, reason: 'unknown_account' },
    });
    expect(kept.length).toBe(before);
  });

  it('keeps a signed event of a studio here', async () => {
    const payload = body(account);
    expect(await webhook(payload, signed(payload))).toEqual({
      status: 200,
      body: { received: true, kept: true },
    });
  });
});
