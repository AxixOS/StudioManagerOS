/**
 * What a studio needs before it can issue an invoice (ADR 0050), set up
 * through the command layer as its owner would: the legal details the
 * invoice names it by, the account it is paid into, and a client of a
 * company with an address and a VAT number. With `booking: true` the client
 * also has a session booked on the site's booking type, for an invoice to be
 * made from. Every person and company here is invented.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { commands } from '@studio/core';
import { connectDatabase, queries } from '@studio/db';
import { asOwner, testDatabase } from './site.ts';

export interface SeededInvoicing {
  client: string;
  company: string;
  /** The day of the booked session, on the studio's clock (`YYYY-MM-DD`). */
  sessionDay: string;
}

export const FIXTURE = {
  businessName: 'Smoke Fotostudio e.U.',
  company: 'Huber & Partner GmbH',
  client: 'Eva Huber',
  iban: 'AT61 1904 3002 3457 3201',
} as const;

/**
 * Presses "Issue …" and hands back the confirmation. Straight after a save the
 * page may still hold the draft as it was before, and issuing that is refused
 * as "changed after it was shown", which is right: then the press is made again
 * once the page has the saved draft.
 */
export async function openIssue(page: Page, button: string): Promise<Locator> {
  const confirm = page.getByRole('alertdialog');
  await expect(async () => {
    await page.getByRole('button', { name: button }).click();
    await expect(confirm).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  return confirm;
}

export async function seedInvoicing(ownerEmail: string, slug: string): Promise<SeededInvoicing> {
  const db = connectDatabase({ url: testDatabase.app, environment: 'test', maxConnections: 2 });
  try {
    const { owner, kernel, membership } = await asOwner(db, ownerEmail, slug);
    const run = async <T>(work: Promise<{ status: string; output?: T }>): Promise<T> => {
      const result = await work;
      if (result.status !== 'done') throw new Error('A seeding command did not run.');
      return result.output as T;
    };

    const legal = await kernel.run(
      commands.site.setLegal,
      {
        profile: {
          businessName: FIXTURE.businessName,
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
        },
        analyticsId: null,
      },
      owner,
    );
    if (legal.status !== 'proposed') throw new Error('The legal profile must be proposed.');
    await kernel.approve(legal.proposal.id, owner);

    await run(
      kernel.run(
        commands.invoicing.setSettings,
        {
          country: 'AT',
          taxMode: 'standard',
          pricesIncludeTax: true,
          paymentTermsDays: 14,
          accountHolder: FIXTURE.businessName,
          iban: FIXTURE.iban,
          bic: null,
        },
        owner,
      ),
    );

    // One service on the price list, for a draft to take a line from.
    await run(
      kernel.run(
        commands.service.add,
        {
          name: 'Family session',
          description: null,
          price: { kind: 'fixed', amountMinor: 24_000, currency: 'EUR' },
        },
        owner,
      ),
    );

    const company = await run<{ id: string }>(
      kernel.run(
        commands.company.add,
        {
          name: FIXTURE.company,
          vatId: 'ATU11111111',
          email: null,
          phone: null,
          street: 'Musterweg 2',
          postcode: '4020',
          city: 'Linz',
          country: 'Österreich',
          notes: null,
        },
        owner,
      ),
    );
    const client = await run<{ id: string }>(
      kernel.run(
        commands.client.add,
        {
          firstName: 'Eva',
          lastName: 'Huber',
          email: `eva.huber.${slug}@example.org`,
          phone: null,
          street: null,
          postcode: null,
          city: null,
          country: null,
          companyId: company.id,
          leadSourceId: null,
          notes: null,
        },
        owner,
      ),
    );

    // A session she booked on the site, three days from now at ten, on the studio's booking type.
    const startsAt = new Date(Date.now() + 3 * 86_400_000);
    startsAt.setUTCHours(9, 0, 0, 0);
    await db.withStudio(membership.studioId, async (tx) => {
      const [type] = await queries.booking.listBookingTypes(tx);
      if (type === undefined) throw new Error('Seed the site with `booking: true` first.');
      await queries.booking.insertAppointment(tx, {
        studioId: membership.studioId,
        bookingTypeId: type.id,
        clientId: client.id,
        leadId: null,
        title: `${type.name}: ${FIXTURE.client}`,
        startsAt,
        endsAt: new Date(startsAt.getTime() + type.durationMinutes * 60_000),
        location: type.location,
        notes: null,
        source: 'booking',
        manageTokenHash: null,
        createdByType: 'visitor',
        createdById: 'smoke',
        now: new Date(),
      });
    });
    return {
      client: FIXTURE.client,
      company: FIXTURE.company,
      sessionDay: startsAt.toISOString().slice(0, 10),
    };
  } finally {
    await db.close();
  }
}
