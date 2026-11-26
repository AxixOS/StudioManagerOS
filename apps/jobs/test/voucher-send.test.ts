/**
 * A paid voucher sent from the jobs app (ADR 0052): the code is made from the
 * order, so a retry carries the same one, and only its hash reaches the
 * command; the buyer gets the PDF at once, or, for a gift, a note now and the
 * recipient the PDF on the day; nothing is sent for a voucher given back.
 * The commands are stood in for; what they decide is tested in core.
 */
import { commands } from '@studio/core';
import type { Kernel } from '@studio/core/kernel';
import { hashCode, voucherCodeFor } from '@studio/core/vouchers';
import type { Env } from '@studio/config/env';
import type { EmailMessage, EmailTransport } from '@studio/email';
import { describe, expect, it } from 'vitest';
import { sendGift, sendToBuyer, voucherHtml } from '../src/functions/vouchers/voucher-send.ts';

const SECRET = 'only-for-these-tests-0123456789abcdef';
const STUDIO = '01890000-0000-7000-8000-00000000000a';
const ORDER = '01890000-0000-7000-8000-00000000000b';

const letter = (overrides: Record<string, unknown> = {}) => ({
  voucherId: '01890000-0000-7000-8000-00000000000c',
  kind: 'value',
  productName: 'Gift voucher',
  valueMinor: 10_000,
  currency: 'EUR',
  validUntil: null,
  voided: false,
  buyer: { name: 'Sam Sample', email: 'sam.sample@example.org' },
  recipient: { name: null, email: null },
  message: null,
  sendOn: null,
  locale: 'en',
  studioName: 'Atelier Nord (demo)',
  studioHost: 'atelier-nord.localhost',
  sentAt: null,
  giftSentAt: null,
  ...overrides,
});

function standIns(loaded: ReturnType<typeof letter>) {
  const issued: unknown[] = [];
  const marked: unknown[] = [];
  const sent: EmailMessage[] = [];
  const printed: string[] = [];
  const kernel = {
    run(command: unknown, input: unknown) {
      const done = (output: unknown) => Promise.resolve({ status: 'done', output });
      if (command === commands.voucher.issue) {
        issued.push(input);
        return done({ voucherId: loaded.voucherId });
      }
      if (command === commands.voucher.letter) return done(loaded);
      if (command === commands.voucher.markSent) {
        marked.push(input);
        return done({ recorded: true });
      }
      throw new Error('A command the voucher job does not call.');
    },
  } as unknown as Kernel;
  const transport = {
    kind: 'mailpit',
    send(message: EmailMessage) {
      sent.push(message);
      return Promise.resolve({ id: 'm' });
    },
  } as unknown as EmailTransport;
  const deps = {
    kernel,
    transport,
    env: { AUTH_SECRET: SECRET } as Env,
    sender: { name: 'StudioManagerOS', address: 'no-reply@example.org' },
    printPdf: (html: string) => {
      printed.push(html);
      return Promise.resolve(Buffer.from('%PDF-1.7'));
    },
  };
  return { deps, issued, marked, sent, printed };
}

describe('sending a paid voucher', () => {
  it('issues it with the hash of the code made from the order, and mails the buyer the PDF', async () => {
    const code = voucherCodeFor(SECRET, ORDER);
    const { deps, issued, marked, sent, printed } = standIns(letter());
    expect(await sendToBuyer(deps, STUDIO, ORDER)).toBe('sent');
    expect(issued).toEqual([
      { orderId: ORDER, codeHash: hashCode(code), codeHint: code.slice(-4) },
    ]);
    expect(JSON.stringify(issued)).not.toContain(code);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('sam.sample@example.org');
    expect(sent[0]?.text).toContain(code);
    expect(sent[0]?.attachments?.[0]).toMatchObject({
      filename: `Voucher-${code.slice(-4)}.pdf`,
      contentType: 'application/pdf',
    });
    // The PDF carries the same code as the email.
    expect(printed[0]).toContain(code);
    expect(sent[0]?.idempotencyKey).toBe(`voucher:${letter().voucherId}:buyer`);
    expect(marked).toEqual([{ voucherId: letter().voucherId, to: 'buyer' }]);
  });

  it('tells the buyer of a gift when it goes, and sends the recipient the PDF on the day', async () => {
    const gift = letter({
      recipient: { name: 'Eva Huber', email: 'eva.huber@example.org' },
      sendOn: '2026-12-24',
      message: 'Happy birthday!',
    });
    const buyer = standIns(gift);
    expect(await sendToBuyer(buyer.deps, STUDIO, ORDER)).toBe('gift_planned');
    expect(buyer.sent[0]?.attachments).toBeUndefined();
    expect(buyer.sent[0]?.text).not.toContain(voucherCodeFor(SECRET, ORDER));
    const day = standIns(gift);
    expect(await sendGift(day.deps, STUDIO, ORDER)).toBe('sent');
    expect(day.sent[0]?.to).toBe('eva.huber@example.org');
    expect(day.sent[0]?.text).toContain('Happy birthday!');
    expect(day.marked).toEqual([{ voucherId: gift.voucherId, to: 'recipient' }]);
    // Given back before its day: nothing goes.
    expect(await sendGift(standIns({ ...gift, voided: true }).deps, STUDIO, ORDER)).toBe('skipped');
  });

  it('draws the PDF from the one component with the one stylesheet', () => {
    const html = voucherHtml({
      locale: 'de',
      studioName: 'Atelier Nord (demo)',
      studioHost: null,
      kind: 'session',
      productName: 'Familienshooting',
      value: '€ 240,00',
      code: 'ABCD-EFGH-JKLM',
      validUntil: null,
      recipientName: null,
      message: null,
    });
    expect(html).toContain('class="doc doc-voucher"');
    expect(html).toContain('.doc-voucher-code');
    expect(html).toContain('Gültig für');
  });
});
