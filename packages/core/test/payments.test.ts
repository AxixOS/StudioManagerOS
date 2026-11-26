/**
 * Paying an invoice through the commands and against Postgres (ADR 0051): the
 * client's link opens one invoice, pressing "Pay" twice makes one checkout, a
 * paid session becomes exactly one payment of what it captured whatever
 * arrives twice, and a refund ends in a credit note for the same amount.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import { hashShareToken, shareTokenFor, type CheckoutFacts } from '../src/payments/domain/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { invoiceProfile } from './payments-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
let invoiceId: string;
let token: string;
const NOW = new Date('2026-11-19T10:00:00Z');
const ACCOUNT = 'acct_1PaymentsTest';

async function approve<T>(
  work: Promise<{ status: string; proposal?: { id: string } }>,
): Promise<T> {
  const proposed = await work;
  if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
    throw new Error('A proposal was expected.');
  }
  return (await kernel.approve(proposed.proposal.id, site.owner)).output as T;
}

const shared = (checkoutId?: string) =>
  run(
    kernel.run(
      commands.invoice.shared,
      { token, ...(checkoutId === undefined ? {} : { checkoutId }) },
      site.visitor,
    ),
  );

/** What Stripe says about a paid session, as `readEvent` keeps it. */
const paid = (checkoutId: string, overrides: Partial<CheckoutFacts> = {}): CheckoutFacts => ({
  kind: 'checkout',
  sessionId: 'cs_test_paymentsOne',
  status: 'complete',
  paymentStatus: 'paid',
  amountTotal: 18_000,
  currency: 'EUR',
  paymentIntentId: 'pi_paymentsOne',
  studioId: site.studioId,
  documentId: invoiceId,
  voucherOrderId: null,
  printOrderId: null,
  checkoutId,
  ...overrides,
});

async function deliver(
  eventId: string,
  facts: CheckoutFacts | Record<string, unknown>,
  type: string,
) {
  const kept = await run(
    kernel.run(
      commands.stripe.recordEvent,
      { accountId: ACCOUNT, eventId, type, facts: facts as CheckoutFacts },
      jobs(site),
    ),
  );
  if (!kept.kept || kept.id === null) return undefined;
  return run(kernel.run(commands.stripe.processEvent, { eventId: kept.id }, jobs(site)));
}

beforeAll(async () => {
  site = await createSiteHarness('payments-one');
  kernel = site.kernelAt(NOW);
  invoiceId = await invoiceProfile(site, kernel, approve);
  // The owner connects; the jobs app records the account Stripe made, and that it takes cards.
  await run(kernel.run(commands.payments.connect, {}, site.owner));
  await run(
    kernel.run(
      commands.payments.recordAccount,
      { accountId: ACCOUNT, state: { cardPayments: 'active', requirementsDue: 0 } },
      jobs(site),
    ),
  );
  await approve(kernel.run(commands.document.send, { documentId: invoiceId }, site.owner));
  const mail = await run(
    kernel.run(commands.document.shareMail, { documentId: invoiceId }, jobs(site)),
  );
  expect(mail.deliverable).toBe(true);
  if (mail.shareId === null || mail.approvalId === null) throw new Error('A share was expected.');
  // The jobs app makes the link from the share and its approval; the command keeps its hash.
  token = shareTokenFor('only-for-this-test', mail.shareId, mail.approvalId);
  await run(
    kernel.run(
      commands.document.shareLink,
      { shareId: mail.shareId, tokenHash: hashShareToken(token) },
      jobs(site),
    ),
  );
});

afterAll(async () => {
  await site.close();
});

describe('paying an invoice by its link', () => {
  it('opens the one invoice, says what is owed, and offers to pay', async () => {
    const view = await shared();
    expect(view).toMatchObject({
      balanceMinor: 18_000,
      status: 'unpaid',
      payable: true,
      checkout: null,
    });
    expect(view.snapshot.number).toMatch(/^2026-\d{4}$/);
    expect(
      await codeOf(kernel.run(commands.invoice.shared, { token: 'x'.repeat(43) }, site.visitor)),
    ).toBe('not_found:invoice');
  });

  it('makes one checkout for two presses, for the balance, and the job is told once', async () => {
    const sealedReturn = 'sealed-return-address-for-the-test';
    const first = await run(
      kernel.run(commands.invoice.checkout, { token, sealedReturn }, site.visitor),
    );
    const second = await run(
      kernel.run(commands.invoice.checkout, { token, sealedReturn }, site.visitor),
    );
    expect(second.checkoutId).toBe(first.checkoutId);
    const loaded = await run(
      kernel.run(commands.checkout.load, { checkoutId: first.checkoutId }, jobs(site)),
    );
    expect(loaded).toMatchObject({
      status: 'requested',
      accountId: ACCOUNT,
      amountMinor: 18_000,
      currency: 'EUR',
      feeMinor: 0,
      idempotencyKey: `checkout:${first.checkoutId}`,
    });
    await run(
      kernel.run(
        commands.checkout.recordSession,
        {
          checkoutId: first.checkoutId,
          sessionId: 'cs_test_paymentsOne',
          url: 'http://stripe.localhost:3120/pay/cs_test_paymentsOne',
          expiresAt: new Date(NOW.getTime() + 86_400_000).toISOString(),
        },
        jobs(site),
      ),
    );
    expect((await shared(first.checkoutId)).checkout).toEqual({
      status: 'open',
      url: 'http://stripe.localhost:3120/pay/cs_test_paymentsOne',
    });
  });

  it('records exactly one payment of what was captured, whatever arrives twice', async () => {
    const view = await shared();
    expect(view.status).toBe('unpaid');
    const checkoutId = (
      await run(
        kernel.run(
          commands.invoice.checkout,
          { token, sealedReturn: 'x'.repeat(20) },
          site.visitor,
        ),
      )
    ).checkoutId;

    // Another studio's session, or another checkout's, changes nothing.
    expect(
      await deliver(
        'evt_foreign',
        paid(checkoutId, { studioId: '01890000-0000-7000-8000-0000000000ff' }),
        'checkout.session.completed',
      ),
    ).toEqual({ outcome: 'not_ours', repeated: false });
    expect(
      await deliver(
        'evt_other_session',
        paid(checkoutId, { sessionId: 'cs_test_another' }),
        'checkout.session.completed',
      ),
    ).toEqual({ outcome: 'not_ours', repeated: false });

    expect(await deliver('evt_paid', paid(checkoutId), 'checkout.session.completed')).toEqual({
      outcome: 'payment_recorded',
      repeated: false,
    });
    // The same event again is not even kept; another event about the same session finds the payment.
    expect(
      await deliver('evt_paid', paid(checkoutId), 'checkout.session.completed'),
    ).toBeUndefined();
    expect(
      await deliver(
        'reconcile:cs_test_paymentsOne:complete',
        paid(checkoutId),
        'checkout.session.reconciled',
      ),
    ).toEqual({ outcome: 'already_recorded', repeated: false });

    const after = await shared(checkoutId);
    expect(after).toMatchObject({ balanceMinor: 0, status: 'paid', payable: false });
    expect(after.checkout?.status).toBe('paid');
    const payments = (
      await run(kernel.run(commands.document.view, { documentId: invoiceId }, site.owner))
    ).payments;
    expect(payments.map((p) => [p.amountMinor, p.source])).toEqual([[18_000, 'stripe']]);
    expect(
      await codeOf(
        kernel.run(
          commands.invoice.checkout,
          { token, sealedReturn: 'x'.repeat(20) },
          site.visitor,
        ),
      ),
    ).toBe('conflict:nothing_to_pay');
  });
});

describe('a refund', () => {
  it('is approved, asked of Stripe, and ends in a credit note for the same amount', async () => {
    const payment = (
      await run(kernel.run(commands.document.view, { documentId: invoiceId }, site.owner))
    ).payments[0];
    if (payment === undefined) throw new Error('A payment was expected.');
    expect(
      await codeOf(
        kernel.run(
          commands.payment.refund,
          { paymentId: payment.id, amountMinor: 18_001 },
          site.owner,
        ),
      ),
    ).toBe('invalid_input:refund_too_high');
    const { refundId } = await approve<{ refundId: string }>(
      kernel.run(
        commands.payment.refund,
        { paymentId: payment.id, amountMinor: 5_000 },
        site.owner,
      ),
    );
    const loaded = await run(kernel.run(commands.refund.load, { refundId }, jobs(site)));
    expect(loaded).toMatchObject({
      status: 'requested',
      accountId: ACCOUNT,
      paymentIntentId: 'pi_paymentsOne',
      amountMinor: 5_000,
      idempotencyKey: `refund:${refundId}`,
    });
    const refunded = {
      kind: 'refund',
      refundId: 're_paymentsOne',
      status: 'succeeded',
      amount: 5_000,
      currency: 'EUR',
      paymentIntentId: 'pi_paymentsOne',
      refundRowId: refundId,
    };
    expect(await deliver('refund:re_paymentsOne:succeeded', refunded, 'refund.created')).toEqual({
      outcome: 'refund_settled',
      repeated: false,
    });
    expect(await deliver('evt_refund_again', refunded, 'refund.updated')).toEqual({
      outcome: 'already_recorded',
      repeated: false,
    });

    const view = await run(
      kernel.run(commands.document.view, { documentId: invoiceId }, site.owner),
    );
    expect(view.payment).toMatchObject({
      balanceMinor: 0,
      status: 'paid',
      creditedMinor: 5_000,
      paidMinor: 13_000,
    });
    const notes = await run(
      kernel.run(commands.document.list, { kind: 'credit_note' }, site.owner),
    );
    expect(notes.documents.map((note) => [note.number, note.grossMinor])).toEqual([
      [expect.stringMatching(/^K-2026-\d{4}$/), 5_000],
    ]);
    // The list says what the invoice says: it once read every invoice as unpaid.
    const invoices = await run(kernel.run(commands.document.list, { kind: 'invoice' }, site.owner));
    expect(invoices.documents.find((each) => each.id === invoiceId)?.payment).toEqual(view.payment);
  });
});
