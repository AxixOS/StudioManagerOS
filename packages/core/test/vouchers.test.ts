/**
 * Vouchers through the commands and against Postgres (ADR 0052): the price
 * comes from the product and the coupon, a coupon's last use is taken once, a
 * paid order issues one voucher whose code alone opens it, it is spent against
 * an issued invoice through the ledger and never twice, and an unused one can
 * be given back within 14 days.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import type { CheckoutFacts } from '../src/payments/domain/index.ts';
import { codeHint, hashCode, voucherCodeFor } from '../src/vouchers/domain/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { invoiceProfile } from './payments-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
let invoiceId: string;
const NOW = new Date('2026-11-20T10:00:00Z');
const ACCOUNT = 'acct_1VouchersTest';
const SECRET = 'only-for-this-test-0123456789abcdef';

async function approve<T>(
  work: Promise<{ status: string; proposal?: { id: string } }>,
): Promise<T> {
  const proposed = await work;
  if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
    throw new Error('A proposal was expected.');
  }
  return (await kernel.approve(proposed.proposal.id, site.owner)).output as T;
}

const order = (input: Record<string, unknown>) =>
  run(
    kernel.run(
      commands.voucher.order,
      {
        amountMinor: null,
        buyerName: 'Sam Sample',
        buyerEmail: 'sam.sample@example.org',
        recipientName: null,
        recipientEmail: null,
        message: null,
        sendOn: null,
        couponCode: null,
        locale: 'en',
        sealedReturn: 'sealed-return-address-for-the-test',
        ...input,
      } as z.input<typeof commands.voucher.order.input>,
      site.visitor,
    ),
  );

/** Stripe says the order's session is paid; the event is kept and acted on. */
async function pay(checkoutId: string, orderId: string, amountTotal: number, n: number) {
  const facts: CheckoutFacts = {
    kind: 'checkout',
    sessionId: `cs_test_voucher${String(n)}`,
    status: 'complete',
    paymentStatus: 'paid',
    amountTotal,
    currency: 'EUR',
    paymentIntentId: `pi_voucher${String(n)}`,
    studioId: site.studioId,
    documentId: null,
    voucherOrderId: orderId,
    printOrderId: null,
    checkoutId,
  };
  const kept = await run(
    kernel.run(
      commands.stripe.recordEvent,
      {
        accountId: ACCOUNT,
        eventId: `evt_voucher${String(n)}`,
        type: 'checkout.session.completed',
        facts,
      },
      jobs(site),
    ),
  );
  if (kept.id === null) throw new Error('The event was kept before.');
  return run(kernel.run(commands.stripe.processEvent, { eventId: kept.id }, jobs(site)));
}

/** What the jobs app does once an order is paid: make the code, keep its hash. */
async function issue(orderId: string): Promise<string> {
  const code = voucherCodeFor(SECRET, orderId);
  await run(
    kernel.run(
      commands.voucher.issue,
      { orderId, codeHash: hashCode(code), codeHint: codeHint(code) },
      jobs(site),
    ),
  );
  return code;
}

beforeAll(async () => {
  site = await createSiteHarness('vouchers-one');
  kernel = site.kernelAt(NOW);
  invoiceId = await invoiceProfile(site, kernel, approve);
  await run(kernel.run(commands.payments.connect, {}, site.owner));
  await run(
    kernel.run(
      commands.payments.recordAccount,
      { accountId: ACCOUNT, state: { cardPayments: 'active', requirementsDue: 0 } },
      jobs(site),
    ),
  );
  const product = (fields: Record<string, unknown>) =>
    run(
      kernel.run(
        commands.voucherProduct.add,
        {
          description: null,
          priceMinor: null,
          rateBp: null,
          amounts: null,
          validityMonths: null,
          onSale: true,
          ...fields,
        } as z.input<typeof commands.voucherProduct.add.input>,
        site.owner,
      ),
    );
  await product({ kind: 'value', name: 'Gift voucher', amounts: [10_000, 5_000] });
  await product({ kind: 'session', name: 'Family session', priceMinor: 24_000, rateBp: 2_000 });
  await run(
    kernel.run(
      commands.coupon.add,
      {
        code: 'xmas-10',
        kind: 'percent',
        value: 1_000,
        maxUses: 1,
        validFrom: null,
        validUntil: '2026-12-24',
        productIds: null,
        active: true,
      },
      site.owner,
    ),
  );
});

afterAll(async () => {
  await site.close();
});

describe('the shop', () => {
  it('lists what is on sale by keys made from names, with amounts smallest first', async () => {
    const shop = await run(kernel.run(commands.voucher.shop, {}, site.visitor));
    expect(shop.payable).toBe(true);
    expect(shop.products.map((p) => [p.key, p.kind, p.amounts, p.priceMinor])).toEqual([
      ['gift-voucher', 'value', [5_000, 10_000], null],
      ['family-session', 'session', null, 24_000],
    ]);
  });

  it('prices an order itself, takes a coupon once, and refuses an amount it does not offer', async () => {
    expect(
      await codeOf(
        kernel.run(
          commands.voucher.order,
          {
            productKey: 'gift-voucher',
            amountMinor: 7_500,
            buyerName: 'Sam Sample',
            buyerEmail: 'sam.sample@example.org',
            recipientName: null,
            recipientEmail: null,
            message: null,
            sendOn: null,
            couponCode: null,
            locale: 'en',
            sealedReturn: 'sealed-return-address-for-the-test',
          },
          site.visitor,
        ),
      ),
    ).toBe('invalid_input:amount_not_offered');
    const first = await order({ productKey: 'family-session', couponCode: ' Xmas 10 ' });
    expect(first.orderId).toMatch(/^[0-9a-f-]{36}$/);
    const loaded = await run(
      kernel.run(commands.checkout.load, { checkoutId: first.checkoutId }, jobs(site)),
    );
    expect(loaded).toMatchObject({
      amountMinor: 21_600,
      item: 'Voucher: Family session',
      documentId: null,
      voucherOrderId: first.orderId,
    });
    // Used up: the next order with it is refused.
    expect(
      await codeOf(
        kernel.run(
          commands.voucher.order,
          {
            productKey: 'family-session',
            amountMinor: null,
            buyerName: 'Sam Sample',
            buyerEmail: 'sam.sample@example.org',
            recipientName: null,
            recipientEmail: null,
            message: null,
            sendOn: null,
            couponCode: 'XMAS10',
            locale: 'en',
            sealedReturn: 'sealed-return-address-for-the-test',
          },
          site.visitor,
        ),
      ),
    ).toBe('invalid_input:coupon_used_up');
  });
});

describe('a voucher bought, spent and given back', () => {
  it('is issued once when paid, spent against an invoice up to what is owed, and never twice', async () => {
    const bought = await order({ productKey: 'gift-voucher', amountMinor: 10_000 });
    expect(await pay(bought.checkoutId, bought.orderId, 10_000, 1)).toEqual({
      outcome: 'voucher_order_paid',
      repeated: false,
    });
    const code = await issue(bought.orderId);
    await issue(bought.orderId);
    const found = await run(kernel.run(commands.voucher.find, { code }, site.owner));
    expect(found).toMatchObject({
      kind: 'value',
      valueMinor: 10_000,
      leftMinor: 10_000,
      state: 'usable',
    });

    // The invoice owes 180.00: the voucher pays 100.00 of it and is spent.
    const spent = await run(
      kernel.run(
        commands.voucher.redeem,
        { code: code.toLowerCase(), documentId: invoiceId },
        site.owner,
      ),
    );
    expect(spent).toMatchObject({ amountMinor: 10_000, leftMinor: 0 });
    expect(
      await codeOf(
        kernel.run(commands.voucher.redeem, { code, documentId: invoiceId }, site.owner),
      ),
    ).toBe('conflict:voucher_spent');
    const view = await run(
      kernel.run(commands.document.view, { documentId: invoiceId }, site.owner),
    );
    expect(view.payment).toMatchObject({ balanceMinor: 8_000, status: 'partially_paid' });

    // Taken back by mistake: the voucher has its value again.
    await run(kernel.run(commands.payment.reverse, { paymentId: spent.paymentId }, site.owner));
    expect((await run(kernel.run(commands.voucher.find, { code }, site.owner))).leftMinor).toBe(
      10_000,
    );
    expect(
      await codeOf(kernel.run(commands.voucher.find, { code: 'ABCD-EFGH-JKLM' }, site.owner)),
    ).toBe('invalid_input:code_unknown');
  });

  it('is given back while unused, within 14 days, and void once Stripe confirms', async () => {
    const bought = await order({ productKey: 'gift-voucher', amountMinor: 5_000 });
    await pay(bought.checkoutId, bought.orderId, 5_000, 2);
    const code = await issue(bought.orderId);
    const listed = await run(kernel.run(commands.voucher.list, {}, site.owner));
    const row = listed.vouchers.find((v) => v.codeHint === code.slice(-4));
    if (row === undefined) throw new Error('The voucher is listed.');
    expect(row.refundable).toBe(true);
    const { refundId } = await approve<{ refundId: string }>(
      kernel.run(commands.voucher.refund, { voucherId: row.id }, site.owner),
    );
    const loaded = await run(kernel.run(commands.refund.load, { refundId }, jobs(site)));
    expect(loaded).toMatchObject({
      accountId: ACCOUNT,
      paymentIntentId: 'pi_voucher2',
      amountMinor: 5_000,
    });
    const kept = await run(
      kernel.run(
        commands.stripe.recordEvent,
        {
          accountId: ACCOUNT,
          eventId: 'refund:re_voucher2:succeeded',
          type: 'refund.created',
          facts: {
            kind: 'refund',
            refundId: 're_voucher2',
            status: 'succeeded',
            amount: 5_000,
            currency: 'EUR',
            paymentIntentId: 'pi_voucher2',
            refundRowId: refundId,
          },
        },
        jobs(site),
      ),
    );
    if (kept.id === null) throw new Error('The refund was kept before.');
    expect(
      await run(kernel.run(commands.stripe.processEvent, { eventId: kept.id }, jobs(site))),
    ).toEqual({ outcome: 'refund_settled', repeated: false });
    expect((await run(kernel.run(commands.voucher.find, { code }, site.owner))).state).toBe(
      'voided',
    );
  });
});
