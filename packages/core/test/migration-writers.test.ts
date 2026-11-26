/**
 * The import's writers against Postgres (ADR 0062): one invented old row of
 * each kind, mapped by its mapper and written in a studio of its own, in the
 * order the import goes, with the migration records the batch command keeps
 * written between them. Nothing an import writes may queue an event.
 */
import { queries, type StudioTx } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandContext, SystemActor } from '../src/kernel/index.ts';
import { writeMapped, type WriteContext, type Written } from '../src/migration/commands/writers.ts';
import { MAPPERS, OLD_TABLES, type Kind, type Line } from '../src/migration/domain/index.ts';
import { hashCode } from '../src/vouchers/domain/code.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let runId: string;
const NOW = new Date('2026-11-25T10:00:00Z');
const approvalId = '00000000-0000-7000-8000-0000000000aa';
const old = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const context = { currency: 'EUR', locale: 'de' as const };

/** Maps and writes one old row as the batch command does, and keeps its record. */
async function step(
  kind: Kind,
  row: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Promise<Written> {
  return site.db.withStudio(site.studioId, async (tx: StudioTx) => {
    const actor: SystemActor = {
      kind: 'system',
      door: 'system',
      source: 'jobs',
      studioId: site.studioId,
    };
    const ctx: CommandContext = {
      studioId: site.studioId,
      actor,
      tx,
      now: NOW,
      approvalId,
      emit: () => Promise.reject(new Error('An import writer queued an event.')),
      entity: () => undefined,
    };
    const w: WriteContext = {
      ctx,
      runId,
      approvalId,
      ...context,
      timeZone: 'Europe/Vienna',
      rateBp: 2000,
    };
    const mapped = MAPPERS[kind](row, context);
    if (!mapped.ok) throw new Error(`mapper skipped: ${mapped.code}`);
    const sourceId = String(row.id);
    const written = await writeMapped(
      w,
      kind,
      { ...(mapped.value as object), ...extra },
      mapped.needs,
      sourceId,
    );
    await queries.migration.insertRecord(tx, {
      studioId: site.studioId,
      runId,
      sourceTable: OLD_TABLES[kind].table,
      sourceId,
      targetId: 'targetId' in written ? written.targetId : null,
      skipped: 'skipped' in written ? written.skipped : null,
    });
    return written;
  });
}

const targetOf = (written: Written): string => {
  if (!('targetId' in written)) throw new Error(`skipped: ${written.skipped}`);
  return written.targetId;
};
const inStudio = <T>(work: (tx: StudioTx) => Promise<T>): Promise<T> =>
  site.db.withStudio(site.studioId, work);

beforeAll(async () => {
  site = await createSiteHarness('migration-writers');
  const run = await site.db.withStudio(site.studioId, (tx) =>
    queries.migration.insertRun(tx, { studioId: site.studioId, requestedBy: site.owner.userId }),
  );
  runId = run.id;
}, 120_000);

afterAll(async () => {
  await site.close();
});

describe('writing what the old system held', () => {
  let clientId: string;

  it('writes a client with its company and source, inactive where it was', async () => {
    clientId = targetOf(
      await step('clients', {
        id: old(1),
        first_name: 'Erika',
        last_name: 'Beispiel',
        email: 'erika@example.com',
        company: 'Beispiel GmbH',
        vat_number: 'ATU00000000',
        lead_source: 'Empfehlung',
        status: 'inactive',
        created_at: new Date('2024-01-02T09:00:00Z'),
      }),
    );
    const client = await inStudio((tx) => queries.clients.findClient(tx, clientId));
    expect(client).toMatchObject({
      firstName: 'Erika',
      emailKey: 'erika@example.com',
      status: 'inactive',
    });
    expect(client?.companyId).not.toBeNull();
    expect(client?.leadSourceId).not.toBeNull();
  });

  it('writes a converted enquiry against the client of its address', async () => {
    const leadId = targetOf(
      await step('leads', {
        id: old(2),
        name: 'Erika Beispiel',
        email: 'Erika@Example.com',
        status: 'won',
      }),
    );
    const lead = await inStudio((tx) => queries.leads.findLead(tx, leadId));
    expect(lead).toMatchObject({ form: 'manual', status: 'converted', clientId });
  });

  it('writes a voucher product at the studio rate, a coupon and a sold voucher that was used', async () => {
    const productId = targetOf(
      await step('voucher-products', {
        id: old(3),
        name: 'Familienshooting',
        price: '290.00',
        validity_period: 36,
      }),
    );
    expect((await inStudio((tx) => queries.vouchers.findProduct(tx, productId)))?.rateBp).toBe(
      2000,
    );
    targetOf(
      await step('coupons', {
        id: old(4),
        code: 'herbst10',
        discount_type: 'percentage',
        discount_value: '10',
        applicable_products: `["${old(3)}"]`,
      }),
    );
    const orderId = targetOf(
      await step('voucher-sales', {
        id: old(5),
        product_id: old(3),
        coupon_id: old(4),
        purchaser_name: 'Max Muster',
        purchaser_email: 'max@example.com',
        voucher_code: 'ALTCODE123',
        original_amount: '290.00',
        discount_amount: '29.00',
        final_amount: '261.00',
        payment_status: 'paid',
        is_redeemed: true,
        redeemed_at: new Date('2025-06-01T12:00:00Z'),
        created_at: new Date('2025-05-01T12:00:00Z'),
      }),
    );
    const order = await inStudio((tx) => queries.vouchers.findOrder(tx, orderId));
    expect(order).toMatchObject({
      productName: 'Familienshooting',
      rateBp: 2000,
      status: 'paid',
      priceMinor: 26_100,
    });
    expect((order?.netMinor ?? 0) + (order?.taxMinor ?? 0)).toBe(26_100);
    const voucher = await inStudio((tx) => queries.vouchers.voucherOfOrder(tx, orderId));
    expect(voucher).toMatchObject({ codeHash: hashCode('ALTCODE123'), codeHint: 'E123' });
    expect(voucher?.voidedAt).toEqual(new Date('2025-06-01T12:00:00Z'));
    expect(voucher?.sentAt).not.toBeNull();
  });

  it('issues an invoice under its old number, with its payment, and the series goes on after it', async () => {
    const documentId = targetOf(
      await step('invoices', {
        id: old(6),
        invoice_number: '2026-0042',
        client_id: old(1),
        issue_date: '2026-03-02',
        due_date: '2026-03-16',
        subtotal: '100.00',
        tax_amount: '20.00',
        total: '120.00',
        status: 'paid',
        document_type: 'invoice',
        show_company: true,
        items: [
          {
            id: 'i1',
            description: 'Portrait',
            quantity: '1',
            unit_price: '100.00',
            tax_rate: '20',
          },
        ],
        payments: [
          {
            id: 'p1',
            amount: '120.00',
            payment_method: 'bank transfer',
            payment_date: '2026-03-10',
          },
        ],
      }),
    );
    const document = await inStudio((tx) => queries.invoicing.findDocument(tx, documentId));
    expect(document).toMatchObject({
      status: 'issued',
      number: '2026-0042',
      grossMinor: 12_000,
      issuedBy: `migration:${approvalId}`,
    });
    expect(document?.snapshot).toMatchObject({
      buyer: { company: 'Beispiel GmbH', name: 'Erika Beispiel' },
    });
    expect(await inStudio((tx) => queries.invoicing.paidOn(tx, documentId))).toBe(12_000);
    expect(await inStudio((tx) => queries.invoicing.lastSequence(tx, 'invoice', 2026))).toBe(42);
  });

  it('writes an appointment for the client, cancelled where it was', async () => {
    const appointmentId = targetOf(
      await step('appointments', {
        id: old(7),
        client_id: old(1),
        title: 'Familienshooting',
        status: 'cancelled',
        start_date_time: '2026-04-01 09:00:00',
        end_date_time: '2026-04-01 10:00:00',
        updated_at: new Date('2026-03-20T08:00:00Z'),
      }),
    );
    const appointment = await inStudio((tx) => queries.booking.findAppointment(tx, appointmentId));
    expect(appointment).toMatchObject({ status: 'cancelled', clientId, source: 'manual' });
  });

  // The old slug with two hyphens in a row waits for the database's own path rule (pages_path_is_canonical).
  it('writes a post at its exact address, waiting to go live, with the day it first went public', async () => {
    const outline: Line[] = [
      { kind: 'h2', spans: [{ text: 'Ablauf' }] },
      { kind: 'p', spans: [{ text: 'Wir nehmen uns Zeit für euch.' }] },
    ];
    const pageId = targetOf(
      await step(
        'posts',
        {
          id: old(8),
          title: 'Hochzeit in Wien: Ablauf und Kosten',
          slug: 'hochzeitsfotograf-wien-ablauf-kosten',
          content_html: '<h2>Ablauf</h2>',
          published: true,
          published_at: new Date('2025-02-14T08:00:00Z'),
        },
        { outline },
      ),
    );
    const page = await inStudio((tx) => queries.site.findPage(tx, pageId));
    expect(page).toMatchObject({
      kind: 'post',
      path: '/blog/hochzeitsfotograf-wien-ablauf-kosten',
      publishedVersionId: null,
      firstPublishedAt: new Date('2025-02-14T08:00:00Z'),
    });
    expect(
      await step(
        'posts',
        {
          id: old(9),
          title: 'Zweimal',
          slug: 'hochzeitsfotograf-wien-ablauf-kosten',
          content: 'x',
        },
        { outline },
      ),
    ).toEqual({ skipped: 'path_taken' });
  });

  it('writes a gallery for the client and a photograph whose bytes are awaited', async () => {
    const galleryId = targetOf(
      await step('galleries', { id: old(10), title: 'Familie', client_id: old(1) }),
    );
    const assetId = targetOf(
      await step('gallery-images', {
        id: old(11),
        gallery_id: old(10),
        filename: 'IMG_0001.jpg',
        url: 'https://old.example/b/1.jpg',
        size_bytes: 2048,
      }),
    );
    const photos = await inStudio((tx) => queries.galleries.photosOf(tx, galleryId));
    expect(photos.map((photo) => photo.assetId)).toEqual([assetId]);
    const asset = await inStudio((tx) => queries.media.findAsset(tx, assetId));
    expect(asset).toMatchObject({ purpose: 'gallery', status: 'uploading', byteSize: 2048 });
  });

  it('skips a row whose client did not come over', async () => {
    expect(await step('galleries', { id: old(12), title: 'Niemand', client_id: old(99) })).toEqual({
      skipped: 'client_not_imported',
    });
  });
});
