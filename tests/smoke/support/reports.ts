/**
 * An invented October for the reports (ADR 0060), made through the command
 * layer as its owner would, each step on its own day: two invoices, payments
 * and a reversed one, a credit note, enquiries from a source, bookings and a
 * cancelled one. The facts are kept here as plain data, so a test computes
 * every figure again on its own. Every person is invented.
 */
import { commands, registry } from '@studio/core';
import { createKernel, createRelay, type Kernel, type UserActor } from '@studio/core/kernel';
import { connectDatabase } from '@studio/db';
import { asOwner, testDatabase } from './site.ts';

export const MONTH = { from: '2026-10-01', to: '2026-10-31' } as const;

/** The documents, at net prices: 20 % on everything but the photo book (10 %). */
export const DOCS = [
  {
    kind: 'invoice',
    day: '2026-10-05',
    client: 'Mara Lind',
    net: 30_000,
    tax: 6_000,
    gross: 36_000,
  },
  {
    kind: 'invoice',
    day: '2026-10-19',
    client: 'Tom Weber',
    net: 15_000,
    tax: 2_000,
    gross: 17_000,
  },
  {
    kind: 'credit_note',
    day: '2026-10-27',
    client: 'Tom Weber',
    net: 5_000,
    tax: 1_000,
    gross: 6_000,
  },
] as const;
export const PAID = [
  { day: '2026-10-07', invoice: 0, amount: 36_000, reversed: false },
  { day: '2026-10-21', invoice: 1, amount: 8_000, reversed: false },
  { day: '2026-10-22', invoice: 1, amount: 1_000, reversed: true },
] as const;
export const LEADS = [
  { day: '2026-10-02', fair: true, converted: true },
  { day: '2026-10-09', fair: true, converted: false },
  { day: '2026-10-15', fair: false, converted: false },
  { day: '2026-10-30', fair: false, converted: true },
] as const;
export const BOOKED = [
  { day: '2026-10-12', cancelled: false },
  { day: '2026-10-14', cancelled: true },
  { day: '2026-10-26', cancelled: false },
] as const;

const PROFILE = {
  businessName: 'Smoke Fotostudio e.U.',
  representative: 'Sam Smoke',
  street: 'Testgasse 1',
  postcode: '1010',
  city: 'Wien',
  country: 'Österreich',
  email: 'hello@smoke.example',
  phone: null,
  vatId: 'ATU00000000',
  registerNumber: null,
  registerCourt: null,
  gisaNumber: null,
  trade: 'Berufsfotograf',
  tradeAuthority: 'Magistratisches Bezirksamt für den 1. Bezirk',
  chamber: null,
  editorialLine: 'Information about the studio’s sessions.',
};

type Line = { description: string; unitPriceMinor: number; rateBp: number };
const LINES: Record<number, Line[]> = {
  0: [{ description: 'Wedding portraits', unitPriceMinor: 30_000, rateBp: 2000 }],
  1: [
    { description: 'Prints', unitPriceMinor: 5_000, rateBp: 2000 },
    { description: 'Photo book', unitPriceMinor: 10_000, rateBp: 1000 },
  ],
};

export async function seedOctober(ownerEmail: string, slug: string): Promise<void> {
  const db = connectDatabase({ url: testDatabase.app, environment: 'test', maxConnections: 2 });
  try {
    const { owner } = await asOwner(db, ownerEmail, slug);
    // The jobs of these facts (PDFs, emails) do not matter here: nothing is sent to them.
    const relay = createRelay({ db, sink: { send: () => Promise.resolve() } });
    const at = (day: string): Kernel =>
      createKernel({ db, registry, relay, now: () => new Date(`${day}T10:00:00Z`) });
    const run = async <T>(work: Promise<{ status: string; output?: unknown }>): Promise<T> => {
      const result = await work;
      if (result.status !== 'done') throw new Error('A seeding command did not run.');
      return result.output as T;
    };
    const approve = async (
      kernel: Kernel,
      work: Promise<{ status: string; proposal?: { id: string } }>,
      by: UserActor,
    ) => {
      const proposed = await work;
      if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
        throw new Error('A proposal was expected.');
      }
      await kernel.approve(proposed.proposal.id, by);
    };
    const first = at('2026-10-01');
    await approve(
      first,
      first.run(commands.site.setLegal, { profile: PROFILE, analyticsId: null }, owner),
      owner,
    );

    const clientOf = async (name: string) => {
      const [firstName = '', lastName = ''] = name.split(' ');
      return (
        await run<{ id: string }>(
          first.run(
            commands.client.add,
            {
              firstName,
              lastName,
              email: `${firstName.toLowerCase()}.${slug}@example.org`,
              phone: null,
              // An invoice names its buyer's address (§ 11): invented, like the people.
              street: 'Musterweg 2',
              postcode: '4020',
              city: 'Linz',
              country: 'Österreich',
              companyId: null,
              leadSourceId: null,
              notes: null,
            },
            owner,
          ),
        )
      ).id;
    };
    const clients = {
      'Mara Lind': await clientOf('Mara Lind'),
      'Tom Weber': await clientOf('Tom Weber'),
    };

    const issue = async (kernel: Kernel, documentId: string, clientId: string, lines: Line[]) => {
      const { fields } = await run<{ fields: Record<string, unknown> }>(
        kernel.run(commands.document.view, { documentId }, owner),
      );
      await run(
        kernel.run(
          commands.document.save,
          {
            documentId,
            clientId,
            locale: fields.locale as 'de' | 'en',
            taxMode: fields.taxMode as 'standard',
            pricesIncludeTax: false,
            discountMinor: 0,
            showCompany: false,
            serviceFrom: MONTH.from,
            serviceUntil: null,
            validUntil: null,
            note: null,
            lines: lines.map((line) => ({ ...line, quantityMilli: 1000, discountMinor: 0 })),
          },
          owner,
        ),
      );
      const saved = await run<{ updatedAt: string }>(
        kernel.run(commands.document.view, { documentId }, owner),
      );
      await approve(
        kernel,
        kernel.run(commands.document.issue, { documentId, updatedAt: saved.updatedAt }, owner),
        owner,
      );
    };

    const ids: string[] = [];
    for (const [index, doc] of DOCS.entries()) {
      const kernel = at(doc.day);
      const clientId = clients[doc.client];
      if (doc.kind === 'invoice') {
        const { id } = await run<{ id: string }>(
          kernel.run(commands.document.create, { kind: 'invoice', clientId }, owner),
        );
        await issue(kernel, id, clientId, LINES[index] ?? []);
        ids.push(id);
      } else {
        const corrected = ids[1] ?? '';
        const { id } = await run<{ id: string }>(
          kernel.run(commands.creditNote.create, { invoiceId: corrected }, owner),
        );
        await issue(kernel, id, clientId, [
          { description: 'Prints', unitPriceMinor: 5_000, rateBp: 2000 },
        ]);
      }
      // A payment comes on its own day, after the invoice it pays.
      for (const paid of PAID.filter(
        (p) => p.invoice === ids.length - 1 && doc.kind === 'invoice',
      )) {
        const on = at(paid.day);
        const { id } = await run<{ id: string }>(
          on.run(
            commands.payment.record,
            {
              documentId: ids[paid.invoice] ?? '',
              amountMinor: paid.amount,
              method: 'bank transfer',
              reference: null,
              receivedOn: paid.day,
            },
            owner,
          ),
        );
        if (paid.reversed) await run(on.run(commands.payment.reverse, { paymentId: id }, owner));
      }
    }

    const fair = await run<{ id: string }>(
      first.run(commands.leadSource.add, { name: 'Wedding fair' }, owner),
    );
    for (const [index, lead] of LEADS.entries()) {
      const kernel = at(lead.day);
      const added = await run<{ id: string }>(
        kernel.run(
          commands.lead.add,
          {
            name: `Enquirer ${String(index + 1)}`,
            email: `enquirer${String(index + 1)}.${slug}@example.org`,
            phone: null,
            companyName: null,
            leadSourceId: lead.fair ? fair.id : null,
            message: null,
          },
          owner,
        ),
      );
      if (lead.converted) {
        await run(
          kernel.run(commands.lead.convert, { leadId: added.id, companyName: null }, owner),
        );
      }
    }
    for (const booked of BOOKED) {
      const made = await run<{ id: string }>(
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
          owner,
        ),
      );
      if (booked.cancelled)
        await run(first.run(commands.appointment.cancel, { appointmentId: made.id }, owner));
    }
  } finally {
    await db.close();
  }
}
