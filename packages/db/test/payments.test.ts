/**
 * Payments in Postgres (ADR 0051): an event's account leads to one studio and
 * nothing else, a Checkout Session can become one payment only, and a refund
 * counts against what was paid only once it succeeded.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isUniqueViolation, queries, type Database, type StudioTx } from '../src/index.ts';
import { demoStudios } from '../src/local/index.ts';
import { openDatabase } from './helpers.ts';

const A = demoStudios.a;
const B = demoStudios.b;
let db: Database;

/** The fixture's invoice of studio A, found by its payment by card: other tests add invoices too. */
async function fixtureInvoice(tx: StudioTx): Promise<{ id: string }> {
  const payment = await queries.payments.paymentForSession(tx, `cs_fixture_${A.slug}`);
  if (payment === undefined) throw new Error('The fixture has a payment by card.');
  return { id: payment.documentId };
}

beforeAll(() => {
  db = openDatabase();
});

afterAll(async () => {
  await db.close();
});

describe('the account an event names', () => {
  it('leads to its own studio, and an account nobody has leads nowhere', async () => {
    expect(await db.studioForStripeAccount(`acct_fixture_${A.slug}`)).toBe(A.id);
    expect(await db.studioForStripeAccount(`acct_fixture_${B.slug}`)).toBe(B.id);
    expect(await db.studioForStripeAccount('acct_nobody')).toBeUndefined();
    expect((await db.stripeConnectedScopes()).sort()).toEqual([A.id, B.id].sort());
  });
});

describe('a payment through Stripe', () => {
  it('is recorded once per Checkout Session, whatever tries twice', async () => {
    const failure = await db
      .withStudio(A.id, async (tx) => {
        const invoice = await fixtureInvoice(tx);
        await queries.invoicing.insertPayment(tx, {
          studioId: A.id,
          documentId: invoice.id,
          amountMinor: 13_000,
          currency: 'EUR',
          source: 'stripe',
          method: 'card',
          reference: `cs_fixture_${A.slug}`,
          receivedOn: '2026-11-12',
          recordedBy: 'stripe',
        });
      })
      .catch((error: unknown) => error);
    expect(isUniqueViolation(failure)).toBe(true);
  });

  it('counts a refund against what was paid only once it succeeded', async () => {
    await db.withStudio(A.id, async (tx) => {
      const invoice = await fixtureInvoice(tx);
      // 50.00 by transfer, 130.00 by card and 10.00 by voucher; the 10.00 refund is only requested.
      expect(await queries.invoicing.paidOn(tx, invoice.id)).toBe(19_000);
      const [refund] = await queries.payments.refundsOf(tx, invoice.id);
      if (refund === undefined) throw new Error('The fixture has a refund.');
      await queries.payments.setRefund(tx, refund.id, {
        status: 'succeeded',
        settledAt: new Date(),
      });
      expect(await queries.invoicing.paidOn(tx, invoice.id)).toBe(18_000);
      // Put back, for the other tests.
      await queries.payments.setRefund(tx, refund.id, { status: 'requested' });
    });
  });
});
