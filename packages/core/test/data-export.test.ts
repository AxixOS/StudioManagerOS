/**
 * A studio's data and a client's, through the commands and against Postgres
 * (ADR 0060): the studio's leaves only by the owner's approved proposal and
 * the job, without a secret column, and can be downloaded for a week; a
 * client's is read for their request; erasing a client is a proposal that
 * keeps the invoice and leaves nothing else that names them.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import { exportKey } from '../src/reports/commands/exports.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { invoiceProfile } from './payments-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
let invoiceId: string;
let clientId: string;
const NOW = new Date('2026-11-24T10:00:00Z');
const SECRET = /token|hash|secret|seal|password|cipher|_key$|^key$|stripe/i;

async function approve<T>(
  work: Promise<{ status: string; proposal?: { id: string } }>,
): Promise<T> {
  const proposed = await work;
  if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
    throw new Error('A proposal was expected.');
  }
  return (await kernel.approve(proposed.proposal.id, site.owner)).output as T;
}

beforeAll(async () => {
  site = await createSiteHarness('data-export');
  kernel = site.kernelAt(NOW);
  invoiceId = await invoiceProfile(site, kernel, approve);
  const listed = await run(kernel.run(commands.client.list, {}, site.owner));
  clientId = listed.clients[0]?.id ?? '';
  await run(
    kernel.run(
      commands.lead.add,
      {
        name: 'Eva Huber',
        email: 'eva.huber@example.org',
        phone: null,
        companyName: null,
        leadSourceId: null,
        message: 'A family portrait in December, please.',
      },
      site.owner,
    ),
  );
}, 120_000);

afterAll(async () => {
  await site.close();
});

describe("the studio's data", () => {
  it('is written out only after the owner approves, and only by the job', async () => {
    expect(await codeOf(kernel.run(commands.studio.export, {}, site.staff))).toBe('forbidden');
    const proposed = await kernel.run(commands.studio.export, {}, site.owner);
    expect(proposed.status).toBe('proposed');
    // Nothing is made before the approval.
    expect((await run(kernel.run(commands.studio.exports, {}, site.owner))).exports).toEqual([]);
    if (proposed.status !== 'proposed') throw new Error('A proposal was expected.');
    const { exportId } = (await kernel.approve(proposed.proposal.id, site.owner)).output as {
      exportId: string;
    };

    expect(await codeOf(kernel.run(commands.studio.exportData, { exportId }, site.owner))).toBe(
      'forbidden',
    );
    const built = await run(kernel.run(commands.studio.exportData, { exportId }, jobs(site)));
    expect(built.key).toBe(exportKey(site.studioId, exportId));
    expect(built.building).toBe(true);
    expect(built.data.clients?.map((row) => row.last_name ?? row.lastName)).toEqual(['Huber']);
    expect(built.data.documents?.map((row) => row.id)).toEqual([invoiceId]);
    expect(built.data.leads).toHaveLength(1);
    for (const [table, rows] of Object.entries(built.data)) {
      for (const row of rows) {
        for (const column of Object.keys(row)) {
          expect(SECRET.test(column), `${table}.${column}`).toBe(false);
        }
      }
    }

    await run(
      kernel.run(
        commands.studio.exportReady,
        { exportId, outcome: 'ready', byteSize: 4_096 },
        jobs(site),
      ),
    );
    const [ready] = (await run(kernel.run(commands.studio.exports, {}, site.owner))).exports;
    expect(ready).toMatchObject({ status: 'ready', byteSize: 4_096, downloadable: true });
    expect(ready?.expiresAt).toBe('2026-12-01T10:00:00.000Z');
    // Once written, it is not loaded again, and a week later it cannot be downloaded.
    expect(
      (await run(kernel.run(commands.studio.exportData, { exportId }, jobs(site)))).building,
    ).toBe(false);
    const later = site.kernelAt(new Date('2026-12-01T10:00:01Z'));
    expect(
      (await run(later.run(commands.studio.exports, {}, site.owner))).exports[0]?.downloadable,
    ).toBe(false);
  });

  it('is closed to the assistant', async () => {
    expect(await codeOf(kernel.run(commands.studio.export, {}, site.assistant))).toBe('forbidden');
  });
});

describe("a client's data", () => {
  it('is read for their request, by the owner', async () => {
    const data = await run(kernel.run(commands.client.export, { clientId }, site.owner));
    expect(data.client?.[0]).toMatchObject({ email: 'eva.huber@example.org' });
    expect(data.documents?.map((row) => row.id)).toEqual([invoiceId]);
    // An enquiry from their address is theirs, though it was never converted.
    expect(data.enquiries?.map((row) => row.message)).toEqual([
      'A family portrait in December, please.',
    ]);
    expect(await codeOf(kernel.run(commands.client.export, { clientId }, site.staff))).toBe(
      'forbidden',
    );
  });

  it('is erased by an approved proposal, while a gallery of theirs waits for the studio', async () => {
    const { galleryId } = await run(
      kernel.run(commands.gallery.create, { clientId, title: 'Family, December' }, site.owner),
    );
    expect(await codeOf(approve(kernel.run(commands.client.erase, { clientId }, site.owner)))).toBe(
      'conflict:client_has_galleries',
    );
    await run(kernel.run(commands.gallery.remove, { galleryId, removed: true }, site.owner));

    const proposed = await kernel.run(commands.client.erase, { clientId }, site.owner);
    expect(proposed.status).toBe('proposed');
    if (proposed.status !== 'proposed') throw new Error('A proposal was expected.');
    expect(proposed.proposal.preview.facts).toContainEqual({ key: 'name', value: 'Eva Huber' });
    await kernel.approve(proposed.proposal.id, site.owner);

    const data = await run(kernel.run(commands.client.export, { clientId }, site.owner));
    const enquiries = await run(kernel.run(commands.lead.list, { view: 'new' }, site.owner));
    // Everything but the issued invoice, whose snapshot is checked below.
    const text = JSON.stringify({ ...data, documents: [], enquiries });
    expect(text).not.toContain('Huber');
    expect(text).not.toContain('eva.huber@example.org');
    expect(text).not.toContain('family portrait');
    // The invoice is kept as it was issued: a record the law keeps.
    const invoice = await run(
      kernel.run(commands.document.view, { documentId: invoiceId }, site.owner),
    );
    expect(invoice.snapshot?.buyer.name).toBe('Eva Huber');
    expect(await codeOf(approve(kernel.run(commands.client.erase, { clientId }, site.owner)))).toBe(
      'conflict:already_erased',
    );
  });
});
