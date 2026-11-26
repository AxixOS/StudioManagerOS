import { describe, expect, it } from 'vitest';
import { renderVoucherEmail } from './render.tsx';
import { EMAIL_LOCALES } from './translator.ts';
import { mailpitTransport } from './transports/mailpit.ts';

const UNFILLED = /\{[a-z]+\}/i;
const voucher = {
  studioName: 'Atelier Nord (demo)',
  productName: 'Family session',
  value: '€ 240,00',
  code: 'ABCD-EFGH-JKLM',
  buyerName: 'Sam Sample',
  recipientName: 'Eva Huber',
  message: 'Happy birthday!',
  sendOn: new Date('2026-12-24T00:00:00Z'),
} as const;

describe('a voucher’s emails (ADR 0052)', () => {
  it.each(EMAIL_LOCALES)('in %s have every placeholder filled', async (locale) => {
    for (const mail of ['buyer', 'gift', 'gift-planned'] as const) {
      const email = await renderVoucherEmail({ ...voucher, mail, locale });
      for (const part of [email.subject, email.html, email.text])
        expect(part).not.toMatch(UNFILLED);
    }
  });

  it('carries the code to the buyer and to the recipient, and only says when to the buyer of a gift', async () => {
    const buyer = await renderVoucherEmail({ ...voucher, mail: 'buyer', locale: 'en' });
    expect(buyer.subject).toBe('Your voucher from Atelier Nord (demo)');
    expect(buyer.text).toContain('ABCD-EFGH-JKLM');
    const gift = await renderVoucherEmail({ ...voucher, mail: 'gift', locale: 'en' });
    expect(gift.subject).toBe('A voucher for you from Sam Sample');
    expect(gift.text).toContain('Happy birthday!');
    expect(gift.text).toContain('ABCD-EFGH-JKLM');
    const planned = await renderVoucherEmail({ ...voucher, mail: 'gift-planned', locale: 'de' });
    expect(planned.text).toContain('Eva Huber bekommt den Gutschein');
    expect(planned.text).toContain('24. Dezember 2026');
    expect(planned.text).not.toContain('ABCD-EFGH-JKLM');
  });

  it('hands Mailpit the PDF as an attachment', async () => {
    let sent: { Attachments?: { Filename: string; Content: string }[] } = {};
    const transport = mailpitTransport('http://mailpit.invalid', (_url, init) => {
      sent = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as typeof sent;
      return Promise.resolve(new Response(JSON.stringify({ ID: 'm1' })));
    });
    await transport.send({
      template: 'voucher-buyer',
      studioId: null,
      to: 'sam.sample@example.org',
      from: { name: 'StudioManagerOS', address: 'no-reply@example.org' },
      subject: 's',
      html: 'h',
      text: 't',
      attachments: [
        { filename: 'voucher.pdf', contentType: 'application/pdf', content: Buffer.from('%PDF') },
      ],
      idempotencyKey: 'k',
    });
    expect(sent.Attachments).toEqual([
      {
        Filename: 'voucher.pdf',
        ContentType: 'application/pdf',
        Content: Buffer.from('%PDF').toString('base64'),
      },
    ]);
  });
});
