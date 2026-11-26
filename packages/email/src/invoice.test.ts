import { describe, expect, it } from 'vitest';
import { renderInvoiceEmail, renderReceiptEmail } from './render.tsx';
import { EMAIL_LOCALES } from './translator.ts';

const UNFILLED = /\{[a-z]+\}/i;
const url =
  'http://atelier-nord.localhost:3000/_invoice/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCd';

describe('an invoice sent to its client (ADR 0051)', () => {
  const invoice = {
    studioName: 'Atelier Nord (demo)',
    clientName: 'Eva Huber',
    number: '2026-0007',
    total: '€ 240,00',
    balance: '€ 240,00',
    dueDate: new Date('2026-12-03T00:00:00Z'),
    url,
  } as const;

  it.each(EMAIL_LOCALES)('in %s has every placeholder filled', async (locale) => {
    for (const dueDate of [invoice.dueDate, null]) {
      const email = await renderInvoiceEmail({ ...invoice, locale, dueDate });
      for (const part of [email.subject, email.html, email.text]) {
        expect(part).not.toMatch(UNFILLED);
      }
    }
  });

  it('says what is open, by when, and carries the link to read and pay it', async () => {
    const email = await renderInvoiceEmail({ ...invoice, locale: 'en' });
    expect(email.subject).toBe('Invoice 2026-0007 from Atelier Nord (demo)');
    expect(email.text).toContain('€ 240,00 is still open, due on December 3, 2026');
    expect(email.text).toContain(url);
    const german = await renderInvoiceEmail({ ...invoice, locale: 'de' });
    expect(german.text).toContain('Rechnung ansehen und bezahlen');
  });
});

describe('a receipt for a payment by card', () => {
  const receipt = {
    studioName: 'Atelier Nord (demo)',
    clientName: 'Eva Huber',
    number: '2026-0007',
    amount: '€ 240,00',
    paidOn: new Date('2026-11-19T00:00:00Z'),
    balance: null,
  } as const;

  it.each(EMAIL_LOCALES)('in %s has every placeholder filled', async (locale) => {
    for (const balance of [null, '€ 40,00']) {
      const email = await renderReceiptEmail({ ...receipt, locale, balance });
      for (const part of [email.subject, email.html, email.text]) {
        expect(part).not.toMatch(UNFILLED);
      }
    }
  });

  it('says what arrived, for which invoice, and whether anything is still open', async () => {
    const email = await renderReceiptEmail({ ...receipt, locale: 'en' });
    expect(email.subject).toBe('Payment received: invoice 2026-0007');
    expect(email.text).toContain('received € 240,00 by card on November 19, 2026');
    expect(email.text).toContain('Nothing more is open');
    const part = await renderReceiptEmail({ ...receipt, locale: 'de', balance: '€ 40,00' });
    expect(part.text).toContain('noch € 40,00 offen');
  });
});
