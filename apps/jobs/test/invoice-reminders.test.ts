/**
 * Payment reminders from the jobs app (ADR 0008, ADR 0020): sent only where a
 * studio switched them on, each sent first and recorded after, under the
 * standing approval, with a key the transport sends once. The commands are
 * stood in for here; what they decide is tested against Postgres in core.
 */
import { commands } from '@studio/core';
import type { DocumentSnapshot } from '@studio/core/invoicing';
import type { Kernel } from '@studio/core/kernel';
import type { Database } from '@studio/db';
import type { EmailMessage, EmailTransport } from '@studio/email';
import { describe, expect, it } from 'vitest';
import { remindStudio, sweepReminders } from '../src/functions/invoicing/invoice-reminders.ts';

const APPROVAL = '0193a000-0000-7000-8000-0000000000ff';

/** An invented invoice to an invented client. */
const snapshot = {
  edition: 1,
  kind: 'invoice',
  number: '2026-0042',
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
    street: null,
    postcode: null,
    city: null,
    country: null,
    vatId: null,
    email: null,
    phone: null,
  },
  buyer: {
    company: null,
    name: 'Eva Huber',
    street: null,
    postcode: null,
    city: null,
    country: null,
    vatId: null,
    email: 'eva.huber@example.org',
  },
  lines: [],
  pricesIncludeTax: true,
  discountMinor: 0,
  taxMode: 'standard',
  rates: [],
  netMinor: 15_000,
  taxMinor: 3_000,
  grossMinor: 18_000,
  taxNote: null,
  note: null,
  payment: { accountHolder: 'Lichtwerk Fotostudio e.U.', iban: 'AT611904300234573201', bic: null },
} satisfies DocumentSnapshot;

function standIns(listed: { approvalId: string | null; due: unknown[] }) {
  const order: string[] = [];
  const sent: EmailMessage[] = [];
  const marked: unknown[] = [];
  const run = (command: unknown, input: unknown) => {
    if (command === commands.invoicing.remindersDue) {
      return Promise.resolve({ status: 'done', output: listed });
    }
    order.push('mark');
    marked.push(input);
    return Promise.resolve({ status: 'done', output: { recorded: true } });
  };
  const kernel = { run } as unknown as Kernel;
  const transport = {
    kind: 'mailpit',
    send(message: EmailMessage) {
      order.push('send');
      sent.push(message);
      return Promise.resolve();
    },
  } as unknown as EmailTransport;
  const sender = { name: 'StudioManagerOS', address: 'no-reply@example.org' };
  return { run, kernel, transport, sender, order, sent, marked };
}

const due = (stage: number, buyerEmail: string | null = snapshot.buyer.email) => ({
  documentId: `document-${String(stage)}`,
  stage,
  balanceMinor: 13_000,
  overdue: stage > 0,
  snapshot: { ...snapshot, buyer: { ...snapshot.buyer, email: buyerEmail } },
});

describe('payment reminders', () => {
  it('are sent, then recorded under the standing approval, once per stage', async () => {
    const it = standIns({ approvalId: APPROVAL, due: [due(0), due(7)] });
    const db = {} as Database;
    expect(await remindStudio({ ...it, db }, 'studio')).toBe(2);
    expect(it.order).toEqual(['send', 'mark', 'send', 'mark']);
    expect(it.sent.map((message) => message.idempotencyKey)).toEqual([
      'invoice:document-0:reminder:0',
      'invoice:document-7:reminder:7',
    ]);
    expect(it.sent[0]).toMatchObject({ to: 'eva.huber@example.org', template: 'invoice-reminder' });
    expect(it.sent[0]?.subject).toContain('Erinnerung: Rechnung 2026-0042');
    expect(it.sent[1]?.subject).toContain('Überfällig: Rechnung 2026-0042');
    expect(it.sent[0]?.text).toContain('130,00');
    expect(it.marked).toEqual([
      { documentId: 'document-0', stage: 0, balanceMinor: 13_000, approvalId: APPROVAL },
      { documentId: 'document-7', stage: 7, balanceMinor: 13_000, approvalId: APPROVAL },
    ]);
  });

  it('skip a client with no email address, and send nothing where they are off', async () => {
    const noAddress = standIns({ approvalId: APPROVAL, due: [due(0, null)] });
    expect(await remindStudio({ ...noAddress, db: {} as Database }, 'studio')).toBe(0);
    expect(noAddress.order).toEqual([]);
    const off = standIns({ approvalId: null, due: [due(0)] });
    expect(await remindStudio({ ...off, db: {} as Database }, 'studio')).toBe(0);
    expect(off.order).toEqual([]);
  });

  it('go studio by studio: one that fails does not stop the others', async () => {
    const it = standIns({ approvalId: APPROVAL, due: [due(0)] });
    let asked = 0;
    const kernel = {
      run(command: unknown, input: unknown) {
        asked += 1;
        if (asked === 1) return Promise.reject(new Error('the first studio fails'));
        return it.run(command, input);
      },
    } as unknown as Kernel;
    const db = {
      invoiceReminderScopes: () => Promise.resolve(['one', 'two']),
    } as unknown as Database;
    expect(await sweepReminders({ ...it, kernel, db })).toEqual({ sent: 1, failed: 1 });
  });
});
