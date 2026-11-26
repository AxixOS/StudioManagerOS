/**
 * Invoices through the commands and against Postgres (ADRs 0008, 0050): a
 * draft says what stops it, issuing is a proposal a person approves and takes
 * the next number, an issued invoice cannot change, a credit note corrects it
 * and never by more than is left, and payments and reminders read the ledger.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import type { LegalProfile } from '../src/site/domain/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let clientId: string;
const NOW = new Date('2026-11-19T10:00:00Z');
let kernel: Kernel;

/** An invented studio and an invented client. Every detail belongs to nobody. */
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

const line = {
  description: 'Portrait session',
  quantityMilli: 1000,
  unitPriceMinor: 18_000,
  rateBp: 2000,
  discountMinor: 0,
};

async function approve<T>(
  work: Promise<{ status: string; proposal?: { id: string } }>,
): Promise<T> {
  const proposed = await work;
  if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
    throw new Error('A proposal was expected.');
  }
  return (await kernel.approve(proposed.proposal.id, site.owner)).output as T;
}

const view = (documentId: string, k: Kernel = kernel) =>
  run(k.run(commands.document.view, { documentId }, site.owner));

/** What a person may change on a draft: everything the view shows but the currency, which is the studio’s. */
const editable = ({ fields }: Awaited<ReturnType<typeof view>>) => ({
  locale: fields.locale,
  taxMode: fields.taxMode,
  pricesIncludeTax: fields.pricesIncludeTax,
  discountMinor: fields.discountMinor,
  showCompany: fields.showCompany,
  serviceFrom: fields.serviceFrom,
  serviceUntil: fields.serviceUntil,
  validUntil: fields.validUntil,
  note: fields.note,
});

/** A draft invoice for the client with one line, saved as a person would. */
async function draftInvoice(lines = [line]) {
  const { id } = await run(
    kernel.run(commands.document.create, { kind: 'invoice', clientId }, site.owner),
  );
  const shown = await view(id);
  await run(
    kernel.run(
      commands.document.save,
      { documentId: id, clientId, ...editable(shown), serviceFrom: '2026-11-18', lines },
      site.owner,
    ),
  );
  return id;
}

const issue = async (documentId: string) =>
  approve<{ number: string }>(
    kernel.run(
      commands.document.issue,
      { documentId, updatedAt: (await view(documentId)).updatedAt },
      site.owner,
    ),
  );

beforeAll(async () => {
  site = await createSiteHarness('invoicing-one');
  kernel = site.kernelAt(NOW);
  const client = await run(
    kernel.run(
      commands.client.add,
      {
        firstName: 'Eva',
        lastName: 'Huber',
        email: 'eva.huber@example.org',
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
  );
  clientId = (client as { id: string }).id;
});

afterAll(async () => {
  await site.close();
});

describe('a draft invoice', () => {
  it('says what stops it being issued, field by field, and issuing is refused until then', async () => {
    const id = await draftInvoice();
    const shown = await view(id);
    expect(shown.problems.map((problem) => problem.code)).toEqual([
      'seller_name_missing',
      'seller_address_missing',
      'seller_vat_id_missing',
    ]);
    // The preview already: nothing is proposed while it is incomplete.
    expect(
      await codeOf(
        kernel.run(
          commands.document.issue,
          { documentId: id, updatedAt: shown.updatedAt },
          site.owner,
        ),
      ),
    ).toBe('invalid_input:document_incomplete');
    await approve(kernel.run(commands.site.setLegal, { profile, analyticsId: null }, site.owner));
    expect((await view(id)).problems).toEqual([]);
    // What it would read: 180.00 with 20 % included is 150.00 and 30.00.
    expect((await view(id)).snapshot).toMatchObject({
      number: null,
      netMinor: 15_000,
      taxMinor: 3_000,
      grossMinor: 18_000,
      seller: { name: 'Lichtwerk Fotostudio e.U.', vatId: 'ATU00000000' },
      buyer: { name: 'Eva Huber', city: 'Linz' },
    });
  });

  it('is issued only by an owner, and only as a person approved it', async () => {
    const id = await draftInvoice();
    const { updatedAt } = await view(id);
    expect(
      await codeOf(kernel.run(commands.document.issue, { documentId: id, updatedAt }, site.staff)),
    ).toBe('forbidden');
    // Proposed, then changed before anybody approved it: what was shown is not what would go out.
    const proposed = await kernel.run(
      commands.document.issue,
      { documentId: id, updatedAt },
      site.owner,
    );
    if (proposed.status !== 'proposed') throw new Error('A proposal was expected.');
    const later = site.kernelAt(new Date(NOW.getTime() + 60_000));
    await run(
      later.run(
        commands.document.save,
        {
          documentId: id,
          clientId,
          ...editable(await view(id)),
          serviceFrom: '2026-11-18',
          lines: [line, line],
        },
        site.owner,
      ),
    );
    expect(await codeOf(kernel.approve(proposed.proposal.id, site.owner))).toBe(
      'conflict:document_changed',
    );
  });
});

describe('the small-business mode', () => {
  it('is refused to a studio with a VAT number, which charges VAT (Matt, 19 Nov 2026)', async () => {
    // The legal profile of this test studio names ATU00000000.
    expect(
      await codeOf(
        kernel.run(
          commands.invoicing.setSettings,
          {
            country: 'AT',
            taxMode: 'small_business',
            pricesIncludeTax: true,
            paymentTermsDays: 14,
            accountHolder: null,
            iban: null,
            bic: null,
          },
          site.owner,
        ),
      ),
    ).toBe('invalid_input:invoice_settings');
  });
});

describe('issuing', () => {
  it('gives consecutive numbers, freezes the invoice and asks for its PDF', async () => {
    const first = await issue(await draftInvoice());
    const secondId = await draftInvoice();
    const second = await issue(secondId);
    const numbers = [first.number, second.number];
    const [a, b] = numbers.map((number) => Number(number.slice(5)));
    expect(numbers.every((number) => number.startsWith('2026-'))).toBe(true);
    expect(b).toBe((a ?? 0) + 1);

    const issued = await view(secondId);
    expect(issued).toMatchObject({ status: 'issued', number: second.number, archived: false });
    expect(issued.snapshot).toMatchObject({
      number: second.number,
      issueDate: '2026-11-19',
      dueDate: '2026-12-03',
    });
    expect(
      await codeOf(
        kernel.run(
          commands.document.save,
          { documentId: secondId, clientId, ...editable(issued), lines: [] },
          site.owner,
        ),
      ),
    ).toBe('conflict:document_issued');
    expect(
      await codeOf(
        kernel.run(commands.document.remove, { documentId: secondId, removed: true }, site.owner),
      ),
    ).toBe('conflict:document_issued');

    // The jobs app makes the PDF once and records it.
    const letter = await run(
      kernel.run(commands.document.letter, { documentId: secondId }, jobs(site)),
    );
    expect(letter.snapshot.number).toBe(second.number);
    expect(letter.storageKey).toBe(`documents/${site.studioId}/${secondId}.pdf`);
    const file = { documentId: secondId, sha256: 'b'.repeat(64), sizeBytes: 12_345 };
    expect(await run(kernel.run(commands.document.recordFile, file, jobs(site)))).toEqual({
      recorded: true,
    });
    expect(await run(kernel.run(commands.document.recordFile, file, jobs(site)))).toEqual({
      recorded: false,
    });
    expect((await view(secondId)).archived).toBe(true);
  });
});

describe('correcting and paying', () => {
  it('a credit note takes off at most what is left, with its own series', async () => {
    const invoiceId = await draftInvoice();
    await issue(invoiceId);
    const { id: noteId } = await run(
      kernel.run(commands.creditNote.create, { invoiceId }, site.owner),
    );
    const note = await view(noteId);
    // Part of it: 50.00 off.
    await run(
      kernel.run(
        commands.document.save,
        {
          documentId: noteId,
          clientId,
          ...editable(note),
          lines: [{ ...line, unitPriceMinor: 5_000 }],
        },
        site.owner,
      ),
    );
    const credited = await issue(noteId);
    expect(credited.number).toMatch(/^K-2026-\d{4}$/);
    expect((await view(noteId)).snapshot?.corrects?.number).toMatch(/^2026-/);

    // A second one may take the 130.00 that is left, not more.
    const { id: tooMuch } = await run(
      kernel.run(commands.creditNote.create, { invoiceId }, site.owner),
    );
    const shown = await view(tooMuch);
    expect(
      await codeOf(
        kernel.run(
          commands.document.issue,
          { documentId: tooMuch, updatedAt: shown.updatedAt },
          site.owner,
        ),
      ),
    ).toBe('invalid_input:credit_too_high');

    const invoice = await view(invoiceId);
    expect(invoice.payment).toMatchObject({
      balanceMinor: 13_000,
      status: 'unpaid',
      creditedMinor: 5_000,
    });
    expect(invoice.creditNotes.map((each) => each.status)).toEqual(['issued', 'draft']);
  });

  it('payments lower the balance, and one recorded by mistake is reversed, not deleted', async () => {
    const invoiceId = await draftInvoice();
    await issue(invoiceId);
    const pay = (amountMinor: number) =>
      run(
        kernel.run(
          commands.payment.record,
          {
            documentId: invoiceId,
            amountMinor,
            method: 'bank transfer',
            reference: null,
            receivedOn: '2026-11-20',
          },
          site.owner,
        ),
      );
    await pay(8_000);
    expect((await view(invoiceId)).payment).toMatchObject({
      balanceMinor: 10_000,
      status: 'partially_paid',
    });
    const wrong = await pay(10_000);
    expect((await view(invoiceId)).payment?.status).toBe('paid');
    await run(kernel.run(commands.payment.reverse, { paymentId: wrong.id }, site.owner));
    const after = await view(invoiceId);
    expect(after.payment).toMatchObject({ balanceMinor: 10_000, status: 'partially_paid' });
    expect(after.payments.map((each) => each.reversed)).toEqual([false, true]);
  });
});

describe('payment reminders', () => {
  it('go out only under a standing approval, once per stage, naming it', async () => {
    const invoiceId = await draftInvoice();
    await issue(invoiceId);
    // Due on 3 Dec; on the due day the reminder of stage 0 is due.
    const dueDay = site.kernelAt(new Date('2026-12-03T09:00:00Z'));
    const asked = () => run(dueDay.run(commands.invoicing.remindersDue, {}, jobs(site)));
    expect(await asked()).toEqual({ approvalId: null, due: [] });

    expect(await codeOf(kernel.run(commands.invoicing.enableReminders, {}, site.staff))).toBe(
      'forbidden',
    );
    await approve(kernel.run(commands.invoicing.enableReminders, {}, site.owner));
    // The daily sweep learns which studios to ask, and nothing else.
    expect(await site.db.invoiceReminderScopes()).toContain(site.studioId);
    const { approvalId, due } = await asked();
    expect(approvalId).not.toBeNull();
    const reminder = due.find((each) => each.documentId === invoiceId);
    expect(reminder).toMatchObject({ stage: 0, balanceMinor: 18_000, overdue: false });

    const marked = {
      documentId: invoiceId,
      stage: 0,
      balanceMinor: 18_000,
      approvalId: approvalId ?? '',
    };
    expect(await run(dueDay.run(commands.invoicing.markReminded, marked, jobs(site)))).toEqual({
      recorded: true,
    });
    expect((await asked()).due.find((each) => each.documentId === invoiceId)).toBeUndefined();

    // Switched off: nothing is listed, and a reminder under the old approval is refused.
    await run(kernel.run(commands.invoicing.disableReminders, {}, site.owner));
    expect(await asked()).toEqual({ approvalId: null, due: [] });
    expect(await site.db.invoiceReminderScopes()).not.toContain(site.studioId);
    expect(
      await codeOf(
        dueDay.run(commands.invoicing.markReminded, { ...marked, stage: 7 }, jobs(site)),
      ),
    ).toBe('conflict:reminders_off');
  });
});
