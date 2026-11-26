import { describe, expect, it } from 'vitest';
import { computeTotals } from '../../invoicing/domain/totals.ts';
import { hashShareToken, platformFeeOf, SHARE_TOKEN, shareTokenFor } from './checkout.ts';
import { readEvent } from './events.ts';
import { refundLines } from './refund.ts';
import { signatureHeader, verifySignature } from './signature.ts';

const SECRET = 'whsec_only-for-these-tests';
const NOW = new Date('2026-11-19T12:00:00Z');
const T = Math.floor(NOW.getTime() / 1000);

describe('the webhook signature, as Stripe makes it', () => {
  const body = '{"id":"evt_1"}';

  it('accepts what was signed with the secret, a moment ago', () => {
    expect(verifySignature(SECRET, signatureHeader(SECRET, body, T - 10), body, NOW)).toBe('valid');
    // Stripe sends one signature per secret while a secret is being rolled over.
    const two = `t=${String(T)},v1=${'0'.repeat(64)},${signatureHeader(SECRET, body, T).split(',')[1] ?? ''}`;
    expect(verifySignature(SECRET, two, body, NOW)).toBe('valid');
  });

  it('refuses another body, another secret, an old event and a header that is not one', () => {
    const header = signatureHeader(SECRET, body, T);
    expect(verifySignature(SECRET, header, '{"id":"evt_2"}', NOW)).toBe('mismatch');
    expect(verifySignature('whsec_another', header, body, NOW)).toBe('mismatch');
    expect(verifySignature(SECRET, signatureHeader(SECRET, body, T - 301), body, NOW)).toBe(
      'too_old',
    );
    expect(verifySignature(SECRET, undefined, body, NOW)).toBe('missing');
    expect(verifySignature(SECRET, 't=abc,v1=xyz', body, NOW)).toBe('malformed');
  });
});

const STUDIO = '01890000-0000-7000-8000-00000000000a';
const DOCUMENT = '01890000-0000-7000-8000-00000000000b';
const CHECKOUT = '01890000-0000-7000-8000-00000000000c';

const sessionEvent = (overrides: Record<string, unknown> = {}, metadata?: unknown) => ({
  id: 'evt_1QxYz',
  type: 'checkout.session.completed',
  account: 'acct_1Studio',
  data: {
    object: {
      id: 'cs_test_a1',
      object: 'checkout.session',
      status: 'complete',
      payment_status: 'paid',
      amount_total: 24_000,
      currency: 'eur',
      payment_intent: 'pi_3Abc',
      metadata: metadata ?? { studio_id: STUDIO, document_id: DOCUMENT, checkout_id: CHECKOUT },
      customer_details: { email: 'client@example.org', name: 'Sam Sample' },
      ...overrides,
    },
  },
});

describe('what is kept of an event', () => {
  it('keeps the facts of a paid session and nothing about the client', () => {
    const read = readEvent(sessionEvent());
    expect(read).toEqual({
      kept: {
        eventId: 'evt_1QxYz',
        accountId: 'acct_1Studio',
        type: 'checkout.session.completed',
        facts: {
          kind: 'checkout',
          sessionId: 'cs_test_a1',
          status: 'complete',
          paymentStatus: 'paid',
          amountTotal: 24_000,
          currency: 'EUR',
          paymentIntentId: 'pi_3Abc',
          studioId: STUDIO,
          documentId: DOCUMENT,
          voucherOrderId: null,
          printOrderId: null,
          checkoutId: CHECKOUT,
        },
      },
    });
    expect(JSON.stringify(read)).not.toContain('client@example.org');
  });

  it('drops what is not one of ours, not on an account, or not acted on', () => {
    // A voucher order's session is read too (ADR 0052); one that names both is not one of ours.
    const voucherSession = readEvent(
      sessionEvent({}, { studio_id: STUDIO, voucher_order_id: DOCUMENT, checkout_id: CHECKOUT }),
    );
    expect(voucherSession).toMatchObject({
      kept: { facts: { documentId: null, voucherOrderId: DOCUMENT } },
    });
    expect(
      readEvent(
        sessionEvent(
          {},
          {
            studio_id: STUDIO,
            document_id: DOCUMENT,
            voucher_order_id: DOCUMENT,
            checkout_id: CHECKOUT,
          },
        ),
      ),
    ).toEqual({ dropped: 'not_handled' });
    expect(readEvent(sessionEvent({}, { order: '42' }))).toEqual({ dropped: 'not_handled' });
    expect(readEvent({ ...sessionEvent(), account: undefined })).toEqual({ dropped: 'no_account' });
    expect(readEvent({ ...sessionEvent(), type: 'payout.paid' })).toEqual({
      dropped: 'not_handled',
    });
    expect(readEvent({ hello: 'world' })).toEqual({ dropped: 'unreadable' });
  });

  it('reads a refund', () => {
    const read = readEvent({
      id: 'evt_2',
      type: 'refund.updated',
      account: 'acct_1Studio',
      data: {
        object: {
          id: 're_9',
          object: 'refund',
          status: 'succeeded',
          amount: 4_000,
          currency: 'eur',
          payment_intent: { id: 'pi_3Abc' },
        },
      },
    });
    expect(read).toMatchObject({
      kept: { facts: { kind: 'refund', refundId: 're_9', status: 'succeeded', amount: 4_000 } },
    });
  });
});

describe('the credit note of a refund', () => {
  const invoice = {
    lines: [
      {
        description: 'Session',
        quantityMilli: 1000,
        unitPriceMinor: 24_000,
        rateBp: 2000,
        discountMinor: 0,
      },
      {
        description: 'Album',
        quantityMilli: 1000,
        unitPriceMinor: 11_000,
        rateBp: 1000,
        discountMinor: 0,
      },
    ],
    discountMinor: 0,
    pricesIncludeTax: true,
    taxMode: 'standard' as const,
  };
  const totalOf = (lines: ReturnType<typeof refundLines>) =>
    computeTotals({ lines, discountMinor: 0, pricesIncludeTax: true, taxMode: 'standard' })
      .grossMinor;

  it('takes off exactly the refund, shared over the rates in proportion', () => {
    const lines = refundLines(invoice, 10_001, 'Refund');
    expect(lines.map((line) => [line.rateBp, line.unitPriceMinor])).toEqual([
      [2000, 6858],
      [1000, 3143],
    ]);
    expect(totalOf(lines)).toBe(10_001);
    expect(totalOf(refundLines(invoice, 35_000, 'Refund'))).toBe(35_000);
  });

  it('keeps the line’s own rate where the studio charges no VAT', () => {
    const lines = refundLines({ ...invoice, taxMode: 'small_business' }, 5_000, 'Refund');
    expect(lines).toEqual([
      {
        description: 'Refund',
        quantityMilli: 1000,
        unitPriceMinor: 5_000,
        rateBp: 2000,
        discountMinor: 0,
      },
    ]);
  });
});

describe('the platform fee and the client’s link', () => {
  it('takes no fee for now, and rounds a fee half-up when there is one', () => {
    expect(platformFeeOf(24_000)).toBe(0);
    expect(platformFeeOf(24_050, 150)).toBe(361);
  });

  it('makes the same link for a retried send, a new one for a new send, and keeps only its hash', () => {
    const token = shareTokenFor(SECRET, 'share-1', 'approval-1');
    expect(token).toMatch(SHARE_TOKEN);
    expect(shareTokenFor(SECRET, 'share-1', 'approval-1')).toBe(token);
    expect(shareTokenFor(SECRET, 'share-1', 'approval-2')).not.toBe(token);
    expect(shareTokenFor('another secret', 'share-1', 'approval-1')).not.toBe(token);
    expect(hashShareToken(token)).not.toContain(token);
  });
});
