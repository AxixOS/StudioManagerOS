import { describe, expect, it } from 'vitest';
import { bmdAmount, bmdDay, bmdPostings, documentsCsv, type ExportDocument } from './accounting.ts';
import {
  bookings,
  bySource,
  conversion,
  enquiries,
  invoicedNet,
  open,
  received,
  topClients,
  type MoneyRows,
} from './metrics.ts';

const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' };
const invoice = (id: string, clientId: string, issueDate: string, net: number, gross: number) => ({
  id,
  clientId,
  issueDate,
  currency: 'EUR',
  netMinor: net,
  grossMinor: gross,
});
const rows: MoneyRows = {
  currency: 'EUR',
  invoices: [
    invoice('i1', 'eva', '2026-11-03', 10_000, 12_000),
    invoice('i2', 'paul', '2026-11-20', 20_000, 24_000),
    invoice('i3', 'eva', '2026-10-28', 5_000, 6_000),
    { ...invoice('i4', 'eva', '2026-11-04', 99_000, 99_000), currency: 'USD' },
  ],
  creditNotes: [{ ...invoice('c1', 'paul', '2026-11-25', 5_000, 6_000), invoiceId: 'i2' }],
  payments: [
    {
      invoiceId: 'i1',
      clientId: 'eva',
      receivedOn: '2026-11-05',
      currency: 'EUR',
      amountMinor: 12_000,
      reversed: false,
    },
    {
      invoiceId: 'i2',
      clientId: 'paul',
      receivedOn: '2026-11-21',
      currency: 'EUR',
      amountMinor: 10_000,
      reversed: false,
    },
    {
      invoiceId: 'i3',
      clientId: 'eva',
      receivedOn: '2026-11-02',
      currency: 'EUR',
      amountMinor: 6_000,
      reversed: true,
    },
    {
      invoiceId: 'i3',
      clientId: 'eva',
      receivedOn: '2026-12-02',
      currency: 'EUR',
      amountMinor: 6_000,
      reversed: false,
    },
  ],
  refunds: [
    {
      invoiceId: 'i1',
      clientId: 'eva',
      succeededOn: '2026-11-10',
      currency: 'EUR',
      amountMinor: 2_000,
    },
  ],
};

describe('the figures of a report, one definition each', () => {
  it('invoiced counts the period’s invoices less its credit notes, in the studio’s currency only', () => {
    expect(invoicedNet(rows, NOVEMBER)).toBe(10_000 + 20_000 - 5_000);
  });

  it('received counts payments not reversed, less refunds, in the period', () => {
    expect(received(rows, NOVEMBER)).toBe(12_000 + 10_000 - 2_000);
  });

  it('open is what is still owed at the end of the period, never less than nothing', () => {
    // i1: 12,000 − (12,000 − 2,000) = 2,000; i2: 24,000 − 10,000 − 6,000 = 8,000; i3: 6,000 (paid in December).
    expect(open(rows, NOVEMBER)).toBe(2_000 + 8_000 + 6_000);
    expect(open(rows, { from: '2026-12-01', to: '2026-12-31' })).toBe(2_000 + 8_000);
  });

  it('counts enquiries, the one conversion rate, bookings, and both per source', () => {
    const leads = [
      { receivedOn: '2026-11-02', sourceId: 'instagram', converted: true },
      { receivedOn: '2026-11-03', sourceId: 'instagram', converted: false },
      { receivedOn: '2026-11-04', sourceId: null, converted: false },
      { receivedOn: '2026-11-05', sourceId: 'google', converted: true },
      { receivedOn: '2026-10-30', sourceId: 'google', converted: true },
    ];
    expect(enquiries(leads, NOVEMBER)).toBe(4);
    expect(conversion(leads, NOVEMBER)).toBe(5_000);
    expect(conversion([], NOVEMBER)).toBeNull();
    expect(bySource(leads, NOVEMBER)).toEqual([
      { sourceId: 'instagram', enquiries: 2, converted: 1, conversion: 5_000 },
      { sourceId: 'google', enquiries: 1, converted: 1, conversion: 10_000 },
      { sourceId: null, enquiries: 1, converted: 0, conversion: 0 },
    ]);
    expect(
      bookings(
        [
          { startsOn: '2026-11-10', cancelled: false },
          { startsOn: '2026-11-11', cancelled: true },
          { startsOn: '2026-12-01', cancelled: false },
        ],
        NOVEMBER,
      ),
    ).toBe(1);
  });

  it('ranks top clients by what they paid, all time', () => {
    expect(topClients(rows)).toEqual([
      { clientId: 'eva', paidMinor: 12_000 - 2_000 + 6_000, invoices: 2 },
      { clientId: 'paul', paidMinor: 10_000, invoices: 1 },
    ]);
  });
});

const exported: ExportDocument[] = [
  {
    kind: 'invoice',
    number: 'R-2026-0001',
    issueDate: '2026-11-03',
    currency: 'EUR',
    client: 'Eva Huber',
    company: null,
    netMinor: 15_000,
    taxMinor: 2_500,
    grossMinor: 17_500,
    rates: [
      { rateBp: 2000, netMinor: 10_000, taxMinor: 2_000 },
      { rateBp: 1000, netMinor: 5_000, taxMinor: 500 },
    ],
    paidMinor: 17_500,
    openMinor: 0,
  },
  {
    kind: 'credit_note',
    number: 'K-2026-0001',
    issueDate: '2026-11-25',
    currency: 'EUR',
    client: 'Paul; "the" Gruber',
    company: 'Gruber, Partner & Co',
    netMinor: 5_000,
    taxMinor: 1_000,
    grossMinor: 6_000,
    rates: [{ rateBp: 2000, netMinor: 5_000, taxMinor: 1_000 }],
    paidMinor: 0,
    openMinor: 0,
  },
];

describe('the accounting export', () => {
  it('writes BMD postings: one row per document and rate, a decimal comma, a credit note negative', () => {
    expect(bmdAmount(12_345)).toBe('123,45');
    expect(bmdAmount(-5)).toBe('-0,05');
    expect(bmdDay('2026-11-03')).toBe('03.11.2026');
    const lines = bmdPostings(exported).trimEnd().split('\r\n');
    expect(lines[0]).toBe(
      'satzart;konto;gkonto;belegnr;belegdatum;buchsymbol;buchcode;prozent;steuercode;betrag;steuer;text',
    );
    expect(lines.slice(1)).toEqual([
      '0;20000;4000;R-2026-0001;03.11.2026;AR;1;20;1;120,00;20,00;Rechnung R-2026-0001 Eva Huber',
      '0;20000;4010;R-2026-0001;03.11.2026;AR;1;10;1;55,00;5,00;Rechnung R-2026-0001 Eva Huber',
      '0;20000;4000;K-2026-0001;25.11.2026;AR;1;20;1;-60,00;-10,00;Korrektur K-2026-0001 Gruber, Partner & Co',
    ]);
    for (const line of lines) expect(line.split(';')).toHaveLength(12);
  });

  it('writes the plain CSV with every field that needs it quoted', () => {
    const lines = documentsCsv(exported).trimEnd().split('\r\n');
    expect(lines[0]).toBe('kind,number,issue_date,client,company,currency,net,tax,gross,paid,open');
    expect(lines[1]).toBe(
      'invoice,R-2026-0001,2026-11-03,Eva Huber,,EUR,150.00,25.00,175.00,175.00,0.00',
    );
    expect(lines[2]).toBe(
      'credit_note,K-2026-0001,2026-11-25,"Paul; ""the"" Gruber","Gruber, Partner & Co",EUR,-50.00,-10.00,-60.00,0.00,0.00',
    );
  });
});
