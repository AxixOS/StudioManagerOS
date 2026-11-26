import { describe, expect, it } from 'vitest';
import { hashCode } from '../../vouchers/domain/code.ts';
import {
  invoiceSnapshot,
  KINDS,
  MAPPERS,
  mapAppointment,
  mapClient,
  mapCoupon,
  mapGallery,
  mapGalleryImage,
  mapInvoice,
  mapLead,
  mapPost,
  mapVoucherProduct,
  mapVoucherSale,
  minorOf,
  OLD_TABLES,
  validityMonthsOf,
  type MapContext,
} from './map.ts';

// Invented rows in the old system's shape. No real person, studio or code.
const context: MapContext = { currency: 'EUR', locale: 'de' };
const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const created = new Date('2025-03-01T10:00:00Z');

const ok = <T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> => {
  if (!result.ok) throw new Error(`skipped: ${(result as unknown as { code: string }).code}`);
  return result as Extract<T, { ok: true }>;
};

describe('reading the old database', () => {
  it('turns its decimals into minor units without a float, and refuses what is no amount', () => {
    expect(minorOf('170.00', 'EUR')).toBe(17_000);
    expect(minorOf('170', 'EUR')).toBe(17_000);
    expect(minorOf('0.1', 'EUR')).toBe(10);
    expect(minorOf('170.005', 'EUR')).toBeUndefined();
    expect(minorOf('1,70', 'EUR')).toBeUndefined();
  });

  it('names a table and its columns for every kind, in import order', () => {
    expect(Object.keys(OLD_TABLES)).toEqual([...KINDS]);
    expect(Object.keys(MAPPERS)).toEqual([...KINDS]);
    expect(OLD_TABLES.invoices.with?.items?.table).toBe('crm_invoice_items');
  });
});

describe('clients and enquiries', () => {
  it('keeps a client with its keys, and names the company and source for the command', () => {
    const mapped = ok(
      mapClient({
        id,
        first_name: ' Erika ',
        last_name: 'Beispiel',
        email: 'Erika.Beispiel+fotos@Example.com',
        phone: '+43 660 0000000',
        address: 'Beispielgasse 1',
        city: 'Wien',
        state: null,
        zip: '1010',
        country: 'AT',
        company: 'Beispiel GmbH',
        vat_number: 'ATU00000000',
        lead_source: 'Instagram',
        notes: 'internal',
        status: 'archived',
        created_at: created,
      }),
    );
    expect(mapped.value).toMatchObject({
      firstName: 'Erika',
      emailKey: 'erika.beispiel@example.com',
      phoneKey: '600000000',
      postcode: '1010',
      notes: 'internal',
      now: created,
    });
    expect(mapped.needs).toEqual({
      company: { name: 'Beispiel GmbH', vatId: 'ATU00000000' },
      leadSource: 'Instagram',
      status: 'inactive',
    });
  });

  it('skips a client without a name', () => {
    expect(mapClient({ id, first_name: ' ', last_name: '' })).toEqual({
      ok: false,
      code: 'name_missing',
    });
  });

  it('brings an enquiry over as one typed in, its status kept', () => {
    const mapped = ok(
      mapLead({
        id,
        name: 'Max Muster',
        email: 'max@example.com',
        status: 'qualified',
        message: 'Hallo',
      }),
    );
    expect(mapped.value).toMatchObject({
      form: 'manual',
      emailKey: 'max@example.com',
      message: 'Hallo',
      now: null,
    });
    expect(mapped.needs.status).toBe('contacted');
  });

  it('skips an enquiry whose address is no address', () => {
    expect(mapLead({ id, name: 'X', email: 'nobody' })).toEqual({
      ok: false,
      code: 'email_invalid',
    });
  });
});

describe('vouchers', () => {
  it('makes a session voucher product whose rate the studio gives', () => {
    const mapped = ok(
      mapVoucherProduct(
        { id, name: 'Familienshooting', price: '290.00', validity_period: 36, is_active: true },
        context,
      ),
    );
    expect(mapped.value).toMatchObject({
      kind: 'session',
      priceMinor: 29_000,
      rateBp: null,
      validityMonths: 36,
      onSale: true,
    });
    expect(validityMonthsOf(365)).toBe(12);
    expect(mapVoucherProduct({ id, name: 'Frei', price: '0' }, context)).toEqual({
      ok: false,
      code: 'price_not_positive',
    });
  });

  it('keeps a coupon in one spelling, a percentage in basis points', () => {
    const mapped = ok(
      mapCoupon(
        {
          id,
          code: 'sommer-10',
          discount_type: 'percentage',
          discount_value: '10.00',
          applicable_products: `["${other}"]`,
        },
        context,
      ),
    );
    expect(mapped.value).toMatchObject({
      code: 'SOMMER10',
      kind: 'percent',
      value: 1000,
      currency: null,
    });
    expect(mapped.needs.productOldIds).toEqual([other]);
    expect(
      mapCoupon({ id, code: 'x', discount_type: 'fixed', discount_value: '5' }, context),
    ).toEqual({ ok: false, code: 'code_invalid' });
  });

  it('keeps a sold voucher only as the hash and last four of its code, and whether it was used', () => {
    const sale = {
      id,
      product_id: other,
      purchaser_name: 'Erika Beispiel',
      purchaser_email: 'erika@example.com',
      voucher_code: 'test-code-aaaa-bbbb',
      original_amount: '100.00',
      discount_amount: '10.00',
      final_amount: '90.00',
      payment_status: 'paid',
      is_redeemed: true,
      redeemed_at: created,
      created_at: created,
    };
    const mapped = ok(mapVoucherSale(sale, context));
    expect(mapped.value).toMatchObject({
      valueMinor: 10_000,
      priceMinor: 9_000,
      discountMinor: 1_000,
      status: 'paid',
    });
    expect(mapped.needs.voucher.codeHash).toBe(hashCode('TESTCODEAAAABBBB'));
    expect(mapped.needs.voucher.codeHint).toBe('BBBB');
    expect(mapped.needs.redeemedAt).toEqual(created);
    expect(JSON.stringify(mapped)).not.toContain('test-code');
    expect(mapVoucherSale({ ...sale, payment_status: 'pending' }, context)).toEqual({
      ok: false,
      code: 'not_paid',
    });
  });
});

describe('invoices', () => {
  const invoice = {
    id,
    invoice_number: '2024-0007',
    client_id: other,
    issue_date: '2024-05-02',
    due_date: '2024-05-16',
    subtotal: '250.00',
    tax_amount: '50.00',
    discount_amount: '0.00',
    total: '300.00',
    currency: 'EUR',
    status: 'paid',
    document_type: 'invoice',
    notes: 'Danke!',
    created_at: created,
    items: [
      {
        id: 'a',
        description: 'Familienshooting',
        quantity: '1.00',
        unit_price: '200.00',
        tax_rate: '20.00',
        sort_order: 0,
      },
      {
        id: 'b',
        description: 'Abzug',
        quantity: '2.00',
        unit_price: '25.00',
        tax_rate: '20.00',
        sort_order: 1,
      },
    ],
    payments: [{ id: 'p', amount: '300.00', payment_method: 'cash', payment_date: '2024-05-10' }],
  };

  it('keeps an issued invoice with its old number, totals added up as this system adds them', () => {
    const mapped = ok(mapInvoice(invoice, context));
    expect(mapped.value).toMatchObject({
      kind: 'invoice',
      status: 'issued',
      number: '2024-0007',
      pricesIncludeTax: false,
      grossMinor: 30_000,
      issueDate: '2024-05-02',
    });
    expect(mapped.needs.payments).toEqual([
      expect.objectContaining({
        amountMinor: 30_000,
        source: 'manual',
        method: 'cash',
        receivedOn: '2024-05-10',
      }),
    ]);
    const party = {
      company: null,
      name: 'X',
      street: null,
      postcode: null,
      city: null,
      country: null,
      vatId: null,
      email: null,
    };
    const snapshot = invoiceSnapshot(mapped.value, mapped.needs, {
      seller: { ...party, phone: null },
      buyer: party,
    });
    expect(snapshot).toMatchObject({
      number: '2024-0007',
      netMinor: 25_000,
      taxMinor: 5_000,
      grossMinor: 30_000,
    });
  });

  it('keeps a draft without a number', () => {
    expect(ok(mapInvoice({ ...invoice, status: 'draft' }, context)).value).toMatchObject({
      status: 'draft',
      number: null,
      issuedAt: null,
    });
  });

  it('skips an invoice whose total is not what its lines add up to', () => {
    expect(mapInvoice({ ...invoice, total: '310.00' }, context)).toEqual({
      ok: false,
      code: 'totals_differ',
    });
  });

  it('skips a correction that names no invoice it corrects', () => {
    expect(mapInvoice({ ...invoice, document_type: 'credit_note' }, context)).toEqual({
      ok: false,
      code: 'credit_note_without_original',
    });
  });
});

describe('appointments, posts and galleries', () => {
  it('keeps an appointment for its client, cancelled where it was', () => {
    const mapped = ok(
      mapAppointment({
        id,
        client_id: other,
        title: 'Babyshooting',
        appointment_type: 'baby',
        status: 'cancelled',
        start_date_time: '2025-04-01 09:00:00',
        end_date_time: '2025-04-01 10:00:00',
        updated_at: created,
      }),
    );
    expect(mapped.value).toMatchObject({
      startsAt: new Date('2025-04-01T09:00:00Z'),
      source: 'manual',
      notes: 'baby',
    });
    expect(mapped.needs).toEqual({ clientOldId: other, cancelledAt: created });
    expect(
      mapAppointment({
        id,
        client_id: other,
        title: 'X',
        start_date_time: '2025-04-01 10:00:00',
        end_date_time: '2025-04-01 10:00:00',
      }),
    ).toEqual({ ok: false, code: 'ends_before_start' });
  });

  it('keeps a post at its exact address, two hyphens in a row included', () => {
    const mapped = ok(
      mapPost(
        {
          id,
          title: 'Hochzeitsfotograf Wien: Ablauf und Kosten',
          slug: 'hochzeitsfotograf-wien-ablauf-kosten--ai-v1',
          content_html: '<p>Text</p>',
          published: true,
          published_at: created,
        },
        context,
      ),
    );
    expect(mapped.value).toMatchObject({
      path: '/blog/hochzeitsfotograf-wien-ablauf-kosten--ai-v1',
      locale: 'de',
      publishedAt: created,
    });
    expect(
      ok(
        mapPost(
          { id, title: 'A family session in Vienna', slug: 'family-session', content: 'x' },
          context,
        ),
      ).value,
    ).toMatchObject({
      locale: 'en',
      publishedAt: null,
    });
    expect(mapPost({ id, title: 'X', slug: 'Not/A slug', content: 'x' }, context)).toEqual({
      ok: false,
      code: 'slug_invalid',
    });
  });

  it('keeps a gallery for its client, a watermarked one without downloads', () => {
    expect(
      ok(
        mapGallery({
          id,
          title: 'Familie',
          client_id: other,
          visible_watermark: true,
          download_enabled: true,
        }),
      ).value,
    ).toMatchObject({
      watermark: true,
      downloads: 'none',
    });
    expect(mapGallery({ id, title: 'Ohne', client_id: null })).toEqual({
      ok: false,
      code: 'no_client',
    });
  });

  it('keeps a photograph to copy, and skips a file no pipeline can show', () => {
    const mapped = ok(
      mapGalleryImage({
        id,
        gallery_id: other,
        filename: 'IMG_0001.JPG',
        url: 'https://old.example/b/1.jpg',
        size_bytes: 1234,
        sort_order: 3,
      }),
    );
    expect(mapped.value).toMatchObject({
      contentType: 'image/jpeg',
      byteSize: 1234,
      purpose: 'gallery',
      position: 3,
    });
    expect(mapped.needs.source).toBe('https://old.example/b/1.jpg');
    expect(mapGalleryImage({ id, gallery_id: other, filename: 'IMG_0001.CR2', url: 'x' })).toEqual({
      ok: false,
      code: 'not_a_photograph',
    });
  });
});
