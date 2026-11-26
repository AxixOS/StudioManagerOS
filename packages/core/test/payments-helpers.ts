/** An issued invoice of 180.00 for an invented client, made through the commands as a person would. */
import { expect } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import type { LegalProfile } from '../src/site/domain/index.ts';
import { run } from './media-helpers.ts';
import type { SiteHarness } from './site-helpers.ts';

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

type Approve = <T>(work: Promise<{ status: string; proposal?: { id: string } }>) => Promise<T>;

export async function invoiceProfile(
  site: SiteHarness,
  kernel: Kernel,
  approve: Approve,
): Promise<string> {
  await approve(kernel.run(commands.site.setLegal, { profile, analyticsId: null }, site.owner));
  const client = (await run(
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
  )) as { id: string };
  const { id } = await run(
    kernel.run(commands.document.create, { kind: 'invoice', clientId: client.id }, site.owner),
  );
  const shown = await run(kernel.run(commands.document.view, { documentId: id }, site.owner));
  const { fields } = shown;
  await run(
    kernel.run(
      commands.document.save,
      {
        documentId: id,
        clientId: client.id,
        locale: fields.locale,
        taxMode: fields.taxMode,
        pricesIncludeTax: fields.pricesIncludeTax,
        discountMinor: fields.discountMinor,
        showCompany: fields.showCompany,
        serviceFrom: '2026-11-18',
        serviceUntil: fields.serviceUntil,
        validUntil: fields.validUntil,
        note: fields.note,
        lines: [
          {
            description: 'Portrait session',
            quantityMilli: 1000,
            unitPriceMinor: 18_000,
            rateBp: 2000,
            discountMinor: 0,
          },
        ],
      },
      site.owner,
    ),
  );
  const saved = await run(kernel.run(commands.document.view, { documentId: id }, site.owner));
  expect(saved.problems).toEqual([]);
  await approve(
    kernel.run(commands.document.issue, { documentId: id, updatedAt: saved.updatedAt }, site.owner),
  );
  return id;
}
