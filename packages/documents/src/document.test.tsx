/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads:
// the jobs app runs it through tsx, which would otherwise expect React in scope.
import type { DocumentSnapshot } from '@studio/core/invoicing';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StudioDocument } from './document.tsx';
import { DOCUMENT_CSS } from './styles.ts';

/** An invented studio, an invented client and an invented company. Every detail belongs to nobody. */
const invoice: DocumentSnapshot = {
  edition: 1,
  kind: 'invoice',
  number: '2026-0007',
  locale: 'de',
  currency: 'EUR',
  issueDate: '2026-11-19',
  dueDate: '2026-12-03',
  validUntil: null,
  serviceFrom: '2026-11-18',
  serviceUntil: null,
  corrects: null,
  seller: {
    company: null,
    name: 'Lichtwerk Fotostudio e.U.',
    street: 'Beispielgasse 1',
    postcode: '1070',
    city: 'Wien',
    country: 'Österreich',
    vatId: 'ATU00000000',
    email: 'hallo@lichtwerk.example',
    phone: null,
  },
  buyer: {
    company: 'Huber & Partner GmbH',
    name: 'Eva Huber',
    street: 'Musterweg 2',
    postcode: '4020',
    city: 'Linz',
    country: 'Österreich',
    vatId: 'ATU11111111',
    email: 'eva.huber@example.org',
  },
  lines: [
    {
      description: 'Business portrait',
      quantityMilli: 1000,
      unitPriceMinor: 18_000,
      rateBp: 2000,
      discountMinor: 0,
      amountMinor: 18_000,
    },
    {
      description: 'Fotobuch',
      quantityMilli: 2000,
      unitPriceMinor: 4_500,
      rateBp: 1000,
      discountMinor: 0,
      amountMinor: 9_000,
    },
  ],
  pricesIncludeTax: true,
  discountMinor: 0,
  taxMode: 'standard',
  rates: [
    { rateBp: 2000, netMinor: 15_000, taxMinor: 3_000, grossMinor: 18_000 },
    { rateBp: 1000, netMinor: 8_182, taxMinor: 818, grossMinor: 9_000 },
  ],
  netMinor: 23_182,
  taxMinor: 3_818,
  grossMinor: 27_000,
  taxNote: null,
  note: null,
  payment: { accountHolder: 'Lichtwerk Fotostudio e.U.', iban: 'AT611904300234573201', bic: null },
};

const html = (snapshot: DocumentSnapshot) =>
  renderToStaticMarkup(<StudioDocument snapshot={snapshot} />);
/** The words as a person reads them: tags out, spaces as one. */
const words = (snapshot: DocumentSnapshot) =>
  html(snapshot)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

describe('an invoice', () => {
  it('says what § 11 asks: who, to whom, when, the number and the breakdown per rate', () => {
    const read = words(invoice);
    for (const fact of [
      'Rechnung 2026-0007',
      'Lichtwerk Fotostudio e.U.',
      'UID: ATU00000000',
      'Eva Huber',
      '4020 Linz',
      'UID: ATU11111111',
      'Leistungsdatum 18.11.2026',
      'Fällig am 03.12.2026',
      'Netto 20 %',
      'USt 20 % € 30,00',
      'USt 10 % € 8,18',
      'Gesamt € 270,00',
      'Preise inkl. USt',
    ]) {
      expect(read, fact).toContain(fact);
    }
  });

  it('shows the company, in bold, above the person, only when it is on the invoice', () => {
    expect(html(invoice)).toContain(
      '<strong class="doc-party-company">Huber &amp; Partner GmbH</strong><span>Eva Huber</span>',
    );
    const person = html({ ...invoice, buyer: { ...invoice.buyer, company: null, vatId: null } });
    expect(person).not.toContain('Huber &amp; Partner');
    expect(person).toContain('<span class="doc-party-company">Eva Huber</span>');
  });

  it('says where to pay, with the IBAN four by four and the number as reference', () => {
    const read = words(invoice);
    expect(read).toContain('AT61 1904 3002 3457 3201');
    expect(read).toContain('Verwendungszweck 2026-0007');
  });

  it('as a draft has no number and says so', () => {
    const read = words({ ...invoice, number: null, issueDate: null, dueDate: null });
    expect(read).toContain('Nummer Entwurf');
    expect(read).toContain('noch keine Rechnung');
    expect(read).not.toContain('Verwendungszweck');
  });

  it('carries the note where no VAT is charged, and shows no rate then', () => {
    const read = words({
      ...invoice,
      taxMode: 'small_business',
      rates: [{ rateBp: 0, netMinor: 27_000, taxMinor: 0, grossMinor: 27_000 }],
      taxMinor: 0,
      netMinor: 27_000,
      taxNote: 'Umsatzsteuerfrei aufgrund der Kleinunternehmerregelung (§ 6 Abs. 1 Z 27 UStG).',
    });
    expect(read).toContain('Kleinunternehmerregelung');
    expect(read).not.toMatch(/USt \d/);
  });
});

describe('a credit note and a quote', () => {
  it('a credit note names the invoice it corrects, and is never called a Gutschrift', () => {
    const read = words({
      ...invoice,
      kind: 'credit_note',
      number: 'K-2026-0001',
      corrects: { number: '2026-0007', issueDate: '2026-11-19' },
      payment: null,
    });
    expect(read).toContain('Rechnungskorrektur K-2026-0001');
    expect(read).toContain('Korrigiert Rechnung 2026-0007 vom 19.11.2026');
    expect(read).not.toContain('Gutschrift');
  });

  it('a quote says until when it stands, in English when it is written in English', () => {
    const read = words({
      ...invoice,
      kind: 'quote',
      locale: 'en',
      number: 'A-2026-0003',
      dueDate: null,
      validUntil: '2026-12-19',
      payment: null,
    });
    expect(read).toContain('Quote A-2026-0003');
    expect(read).toContain('Valid until 19 Dec 2026');
    expect(read).toContain('Total €270.00');
  });
});

describe('the stylesheet', () => {
  it('styles nothing outside a document, and prints on A4', () => {
    // Every rule's selectors, the ones inside an @media block too.
    const selectors = [...DOCUMENT_CSS.matchAll(/(?:^|[{}])\s*([^{}@]+)\{/g)]
      .flatMap((match) => (match[1] ?? '').split(','))
      .map((selector) => selector.trim())
      .filter((selector) => selector !== '');
    expect(selectors.length).toBeGreaterThan(20);
    for (const selector of selectors) expect(selector, selector).toMatch(/^\.doc/);
    expect(DOCUMENT_CSS).toContain('size: A4');
  });
});
