/**
 * Where enquiries come from, through the commands and against Postgres: a
 * studio adds, renames, removes and puts back its sources, and an enquiry or
 * a client keeps naming the source it came from.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { codeOf } from './helpers.ts';
import { run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('sources-one');
});

afterAll(async () => {
  await site.close();
});

const names = async (): Promise<string[]> =>
  (await run(site.kernel.run(commands.leadSource.list, {}, site.staff))).sources.map(
    (source) => source.name,
  );

describe('lead sources', () => {
  it('are added once per name, renamed, removed and put back', async () => {
    const fair = await run(
      site.kernel.run(commands.leadSource.add, { name: ' Hochzeitsmesse ' }, site.staff),
    );
    expect(fair.name).toBe('Hochzeitsmesse');
    expect(
      await codeOf(
        site.kernel.run(commands.leadSource.add, { name: 'hochzeitsmesse' }, site.staff),
      ),
    ).toBe('conflict:source_exists');
    const renamed = await run(
      site.kernel.run(
        commands.leadSource.rename,
        { sourceId: fair.id, name: 'Wedding fair' },
        site.staff,
      ),
    );
    expect(renamed.name).toBe('Wedding fair');
    await run(site.kernel.run(commands.leadSource.remove, { sourceId: fair.id }, site.staff));
    expect(await names()).not.toContain('Wedding fair');
    await run(site.kernel.run(commands.leadSource.restore, { sourceId: fair.id }, site.staff));
    expect(await names()).toContain('Wedding fair');
    // The assistant role reads, and changes nothing.
    expect(
      await codeOf(site.kernel.run(commands.leadSource.add, { name: 'X' }, site.assistant)),
    ).toBe('forbidden');
  });

  it('stay named on the enquiries and clients that carry them once removed', async () => {
    const source = await run(
      site.kernel.run(commands.leadSource.add, { name: 'Newsletter' }, site.owner),
    );
    const lead = await run(
      site.kernel.run(
        commands.lead.add,
        {
          name: 'Eva Huber',
          email: 'eva.sources@example.org',
          phone: null,
          companyName: null,
          leadSourceId: source.id,
          message: null,
        },
        site.owner,
      ),
    );
    const converted = await run(
      site.kernel.run(commands.lead.convert, { leadId: lead.id, companyName: null }, site.owner),
    );
    await run(site.kernel.run(commands.leadSource.remove, { sourceId: source.id }, site.owner));

    expect(
      (await run(site.kernel.run(commands.lead.get, { leadId: lead.id }, site.owner))).source?.name,
    ).toBe('Newsletter');
    const client = await run(
      site.kernel.run(commands.client.get, { clientId: converted.client.id ?? '' }, site.owner),
    );
    expect(client.client.source?.name).toBe('Newsletter');
    // Changing the client keeps the removed source it came from.
    const kept = await run(
      site.kernel.run(
        commands.client.update,
        {
          clientId: client.client.id,
          client: {
            firstName: 'Eva',
            lastName: 'Huber',
            email: 'eva.sources@example.org',
            phone: null,
            street: null,
            postcode: null,
            city: 'Wien',
            country: null,
            companyId: null,
            leadSourceId: source.id,
            notes: null,
          },
          status: 'active',
        },
        site.owner,
      ),
    );
    expect(kept.source?.name).toBe('Newsletter');
  });
});
