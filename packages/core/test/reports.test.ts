/**
 * The reports and the accounting export through the commands and against
 * Postgres (ADR 0060). An invented month is made as a person makes it:
 * invoices issued on two days, payments, a reversed payment, a credit note,
 * enquiries from a source, bookings and a cancelled one. Every figure is then
 * computed again here, from the plain facts this file wrote down, and the
 * export is read back as its format says.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import { BMD_COLUMNS, CSV_COLUMNS } from '../src/reports/domain/index.ts';
import type { LegalProfile } from '../src/site/domain/index.ts';
import { codeOf } from './helpers.ts';
import { run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
const at = (moment: string): Kernel => site.kernelAt(new Date(moment));

const profile: LegalProfile = {
  businessName: 'Lichtwerk Fotostudio e.U.',
  representative: 'Lena Beispiel',
  street: 'Beispielgasse 1',
  postcode: '1070',
  city: 'Wien',
  country: 'Österreich',
  email: 'hallo@lichtwerk.example',
  phone: null,
  vatId: 'ATU00000000',
  registerNumber: null,
  registerCourt: null,
  gisaNumber: null,
  trade: 'Berufsfotograf',
  tradeAuthority: 'Magistratisches Bezirksamt für den 7. Bezirk',
  chamber: null,
  editorialLine: 'Information über die Leistungen des Studios.',
};

async function approve<T>(
  kernel: Kernel,
  work: Promise<{ status: string; proposal?: { id: string } }>,
): Promise<T> {
  const proposed = await work;
  if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
    throw new Error('A proposal was expected.');
  }
  return (await kernel.approve(proposed.proposal.id, site.owner)).output as T;
}

type Line = { description: string; unitPriceMinor: number; rateBp: number };

async function addClient(kernel: Kernel, firstName: string, lastName: string): Promise<string> {
  const client = (await run(
    kernel.run(
      commands.client.add,
      {
        firstName,
        lastName,
        email: `${firstName.toLowerCase()}@example.org`,
        phone: null,
        street: 'Musterweg 2',
        postcode: '4020',
        city: 'Linz',
        country: 'Österreich',
        companyId: null,
        leadSourceId: null,
        notes: null,
      },
      site.owner,
    ),
  )) as { id: string };
  return client.id;
}

/** Saves a draft's lines, net prices, and issues it on the kernel's day. */
async function issue(kernel: Kernel, documentId: string, clientId: string, lines: Line[]) {
  const { fields } = await run(kernel.run(commands.document.view, { documentId }, site.owner));
  await run(
    kernel.run(
      commands.document.save,
      {
        documentId,
        clientId,
        locale: fields.locale,
        taxMode: fields.taxMode,
        pricesIncludeTax: false,
        discountMinor: 0,
        showCompany: fields.showCompany,
        serviceFrom: '2026-11-01',
        serviceUntil: null,
        validUntil: fields.validUntil,
        note: null,
        lines: lines.map((line) => ({ ...line, quantityMilli: 1000, discountMinor: 0 })),
      },
      site.owner,
    ),
  );
  const saved = await run(kernel.run(commands.document.view, { documentId }, site.owner));
  expect(saved.problems).toEqual([]);
  return approve<{ number: string }>(
    kernel,
    kernel.run(commands.document.issue, { documentId, updatedAt: saved.updatedAt }, site.owner),
  );
}

async function invoice(kernel: Kernel, clientId: string, lines: Line[]): Promise<string> {
  const { id } = await run(
    kernel.run(commands.document.create, { kind: 'invoice', clientId }, site.owner),
  );
  await issue(kernel, id, clientId, lines);
  return id;
}

/*
 * The month, as plain facts. The figures below are computed from these and
 * nothing else; the commands compute them from the database.
 */
const DOCS = [
  { kind: 'invoice', day: '2026-11-03', client: 'eva', net: 18_000, gross: 21_600 },
  { kind: 'invoice', day: '2026-11-20', client: 'jon', net: 15_000, gross: 17_000 },
  { kind: 'credit', day: '2026-11-25', client: 'jon', net: 5_000, gross: 6_000 },
] as const;
const PAID = [
  { day: '2026-11-05', invoice: 0, amount: 21_600, reversed: false },
  { day: '2026-11-21', invoice: 1, amount: 7_000, reversed: false },
  { day: '2026-11-22', invoice: 1, amount: 1_000, reversed: true },
] as const;
const LEADS = [
  { day: '2026-11-04', fair: true, converted: true },
  { day: '2026-11-12', fair: true, converted: false },
  { day: '2026-11-26', fair: false, converted: false },
] as const;
const BOOKED = [
  { day: '2026-11-10', cancelled: false },
  { day: '2026-11-14', cancelled: true },
  { day: '2026-12-02', cancelled: false },
] as const;

const inside = (day: string, from: string, to: string) => day >= from && day <= to;
const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
function expected(from: string, to: string) {
  const owedOn = (index: 0 | 1) =>
    Math.max(
      0,
      DOCS[index].gross -
        total(
          PAID.filter((p) => p.invoice === index && !p.reversed && p.day <= to).map(
            (p) => p.amount,
          ),
        ) -
        // The one credit note corrects the second invoice.
        (index === 1 && DOCS[2].day <= to ? DOCS[2].gross : 0),
    );
  const leads = LEADS.filter((lead) => inside(lead.day, from, to));
  return {
    invoicedMinor: total(
      DOCS.filter((d) => inside(d.day, from, to)).map((d) =>
        d.kind === 'credit' ? -d.net : d.net,
      ),
    ),
    receivedMinor: total(
      PAID.filter((p) => !p.reversed && inside(p.day, from, to)).map((p) => p.amount),
    ),
    openMinor: total(([0, 1] as const).filter((i) => DOCS[i].day <= to).map(owedOn)),
    enquiries: leads.length,
    conversionBp:
      leads.length === 0
        ? null
        : Math.round((leads.filter((l) => l.converted).length * 10_000) / leads.length),
    bookings: BOOKED.filter((b) => !b.cancelled && inside(b.day, from, to)).length,
  };
}

beforeAll(async () => {
  site = await createSiteHarness('reports');
  const first = at('2026-11-03T09:00:00Z');
  await approve(
    first,
    first.run(commands.site.setLegal, { profile, analyticsId: null }, site.owner),
  );
  const eva = await addClient(first, 'Eva', 'Huber');
  const jon = await addClient(first, 'Jon', 'Berger');

  const one = await invoice(first, eva, [
    { description: 'Portrait session', unitPriceMinor: 18_000, rateBp: 2000 },
  ]);
  const two = await invoice(at('2026-11-20T09:00:00Z'), jon, [
    { description: 'Prints', unitPriceMinor: 5_000, rateBp: 2000 },
    { description: 'Photo book', unitPriceMinor: 10_000, rateBp: 1000 },
  ]);
  const ids = [one, two] as const;
  for (const paid of PAID) {
    const kernel = at(`${paid.day}T12:00:00Z`);
    const { id } = await run(
      kernel.run(
        commands.payment.record,
        {
          documentId: ids[paid.invoice],
          amountMinor: paid.amount,
          method: 'bank transfer',
          reference: null,
          receivedOn: paid.day,
        },
        site.owner,
      ),
    );
    if (paid.reversed)
      await run(kernel.run(commands.payment.reverse, { paymentId: id }, site.owner));
  }
  const late = at('2026-11-25T09:00:00Z');
  const { id: note } = await run(
    late.run(commands.creditNote.create, { invoiceId: two }, site.owner),
  );
  await issue(late, note, jon, [{ description: 'Prints', unitPriceMinor: 5_000, rateBp: 2000 }]);

  const fair = await run(first.run(commands.leadSource.add, { name: 'Wedding fair' }, site.owner));
  for (const [index, lead] of LEADS.entries()) {
    const kernel = at(`${lead.day}T10:00:00Z`);
    const added = await run(
      kernel.run(
        commands.lead.add,
        {
          name: `Enquirer ${String(index)}`,
          email: `enquirer${String(index)}@example.org`,
          phone: null,
          companyName: null,
          leadSourceId: lead.fair ? fair.id : null,
          message: null,
        },
        site.owner,
      ),
    );
    if (lead.converted) {
      await run(
        kernel.run(commands.lead.convert, { leadId: added.id, companyName: null }, site.owner),
      );
    }
  }
  for (const booked of BOOKED) {
    const made = await run(
      first.run(
        commands.appointment.add,
        {
          title: 'Session',
          startsAt: `${booked.day}T09:00:00Z`,
          endsAt: `${booked.day}T10:00:00Z`,
          location: null,
          notes: null,
          clientId: null,
        },
        site.owner,
      ),
    );
    if (booked.cancelled) {
      await run(first.run(commands.appointment.cancel, { appointmentId: made.id }, site.owner));
    }
  }
}, 120_000);

afterAll(async () => {
  await site.close();
});

const overview = (from: string, to: string) =>
  run(site.kernel.run(commands.report.overview, { from, to }, site.staff));

describe('the reports', () => {
  it.each([
    ['2026-11-01', '2026-11-30'],
    ['2026-11-01', '2026-11-10'],
    ['2026-11-01', '2026-11-20'],
    ['2026-11-21', '2026-12-31'],
    ['2026-10-01', '2026-10-31'],
  ])('every figure from %s to %s is the one computed on its own', async (from, to) => {
    const figures = await overview(from, to);
    expect(figures).toMatchObject({ currency: 'EUR', ...expected(from, to) });
  });

  it('counts the enquiries of each source and names the best clients by what they paid', async () => {
    const figures = await overview('2026-11-01', '2026-11-30');
    expect(figures.sources).toEqual([
      { name: 'Wedding fair', enquiries: 2, converted: 1, conversionBp: 5000 },
      { name: null, enquiries: 1, converted: 0, conversionBp: 0 },
    ]);
    expect(
      figures.topClients.map(({ name, paidMinor, invoices }) => ({ name, paidMinor, invoices })),
    ).toEqual([
      { name: 'Eva Huber', paidMinor: 21_600, invoices: 1 },
      { name: 'Jon Berger', paidMinor: 7_000, invoices: 1 },
    ]);
  });

  it('refuses a period that runs backwards', async () => {
    expect(
      await codeOf(
        site.kernel.run(
          commands.report.overview,
          { from: '2026-11-30', to: '2026-11-01' },
          site.owner,
        ),
      ),
    ).toBe('invalid_input');
  });
});

const exported = (format: 'csv' | 'bmd', from = '2026-11-01', to = '2026-11-30') =>
  run(site.kernel.run(commands.accounting.export, { from, to, format }, site.owner));
const amount = (field: string) => Math.round(Number(field.replace(',', '.')) * 100);

describe('the accounting export', () => {
  it('writes BMD postings: one per document and rate, the credit note negative, the sums the documents’', async () => {
    const file = await exported('bmd');
    expect(file.filename).toBe('bmd-2026-11-01_2026-11-30.csv');
    const [head, ...rows] = file.body.trimEnd().split('\r\n');
    expect(head).toBe(BMD_COLUMNS.join(';'));
    const postings = rows.map((row) => row.split(';'));
    for (const posting of postings) {
      expect(posting).toHaveLength(BMD_COLUMNS.length);
      expect(posting[4]).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
      expect(posting[9]).toMatch(/^-?\d+,\d{2}$/);
    }
    // Invoice one at 20 %, invoice two at 20 % and 10 %, the credit note at 20 %.
    expect(postings.map((p) => [p[2], p[7], p[9], p[10]])).toEqual([
      ['4000', '20', '216,00', '36,00'],
      ['4000', '20', '60,00', '10,00'],
      ['4010', '10', '110,00', '10,00'],
      ['4000', '20', '-60,00', '-10,00'],
    ]);
    const gross = DOCS.map((d) => (d.kind === 'credit' ? -d.gross : d.gross));
    expect(total(postings.map((p) => amount(p[9] ?? '')))).toBe(total(gross));
  });

  it('writes the plain CSV with what is paid and open at the end of the period', async () => {
    const file = await exported('csv');
    const [head, ...rows] = file.body.trimEnd().split('\r\n');
    expect(head).toBe(CSV_COLUMNS.join(','));
    const byColumn = rows.map(
      (row) =>
        Object.fromEntries(
          row.split(',').map((value, index) => [CSV_COLUMNS[index], value] as const),
        ) as Record<(typeof CSV_COLUMNS)[number], string>,
    );
    expect(
      byColumn.map((row) => [row.kind, row.client, row.net, row.gross, row.paid, row.open]),
    ).toEqual([
      ['invoice', 'Eva Huber', '180.00', '216.00', '216.00', '0.00'],
      ['invoice', 'Jon Berger', '150.00', '170.00', '70.00', '40.00'],
      ['credit_note', 'Jon Berger', '-50.00', '-60.00', '0.00', '0.00'],
    ]);
  });

  it('holds only the documents of the period, and is the owner’s', async () => {
    const early = await exported('bmd', '2026-11-01', '2026-11-10');
    expect(early.body.trimEnd().split('\r\n')).toHaveLength(2);
    expect(
      await codeOf(
        site.kernel.run(
          commands.accounting.export,
          { from: '2026-11-01', to: '2026-11-30', format: 'csv' },
          site.staff,
        ),
      ),
    ).toBe('forbidden');
  });
});
