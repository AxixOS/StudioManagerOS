/**
 * The print shop through the commands and against Postgres (ADR 0055): a
 * studio in dollars connects its lab account and sells a print at its own
 * price; a client orders it from a gallery photograph, priced here and never
 * by the form; the paid order is claimed once and placed with one key; the
 * lab's events are kept once and move the order only forward; the lab's
 * price never reaches the portal.
 */
import { queries } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel, PortalActor } from '../src/kernel/index.ts';
import type { CheckoutFacts } from '../src/payments/domain/index.ts';
import { hashPortalToken, portalTokenFor } from '../src/portal/domain/index.ts';
import { asClient } from '../src/testing/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, photo, processed, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let euro: SiteHarness;
let kernel: Kernel;
let anna: PortalActor;
let ref: string;
let photoName: string;
let productId: string;
const NOW = new Date('2026-11-23T20:00:00Z');
const SECRET = 'only-for-this-test-0123456789abcdef';
const ACCOUNT = 'acct_1PrintsTest';
const address = {
  name: 'Anna Example',
  addr1: '1 Main St',
  addr2: null,
  city: 'Springfield',
  state: 'IL',
  zip: '62701',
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

/** A client of the studio with a sent gallery of one photograph, signed in to the portal. */
async function clientWithGallery(): Promise<void> {
  const client = (await run(
    kernel.run(
      commands.client.add,
      {
        firstName: 'Anna',
        lastName: 'Example',
        email: 'anna.prints@example.org',
        phone: null,
        street: null,
        postcode: null,
        city: null,
        country: null,
        companyId: null,
        leadSourceId: null,
        notes: null,
      },
      site.owner,
    ),
  )) as { id: string };
  const { galleryId } = await run(
    kernel.run(commands.gallery.create, { clientId: client.id, title: 'Portraits' }, site.owner),
  );
  const { assetId } = await run(
    kernel.run(commands.gallery.beginUpload, { ...photo, galleryId }, site.owner),
  );
  await run(kernel.run(commands.asset.completeUpload, { assetId, multipart: null }, site.owner));
  await run(kernel.run(commands.asset.recordProcessed, { assetId, ...processed }, jobs(site)));
  await approve(kernel.run(commands.gallery.send, { galleryId, locale: 'en' }, site.owner));
  const [link] = await site.db.withStudio(site.studioId, (tx) => queries.portal.newestLinks(tx, 1));
  const token = portalTokenFor(SECRET, link?.id ?? '');
  await run(
    kernel.run(
      commands.portal.keepLink,
      { linkId: link?.id ?? '', tokenHash: hashPortalToken(token) },
      jobs(site),
    ),
  );
  const signed = await run(kernel.run(commands.portal.signIn, { token }, site.visitor));
  if (signed.status !== 'signed-in') throw new Error('Not signed in.');
  const found = await run(
    kernel.run(commands.portal.session, { token: signed.sessionToken }, site.visitor),
  );
  anna = asClient(site.studioId, found?.viewerId ?? '', found?.clientId ?? null);
  const listed = await run(kernel.run(commands.gallery.view, { galleryId }, site.owner));
  ref = listed.ref;
  photoName = listed.photos[0]?.publicId ?? '';
}

beforeAll(async () => {
  site = await createSiteHarness('prints-one', { currency: 'USD', timeZone: 'America/Chicago' });
  euro = await createSiteHarness('prints-two');
  kernel = site.kernelAt(NOW);
  await run(kernel.run(commands.payments.connect, {}, site.owner));
  await run(
    kernel.run(
      commands.payments.recordAccount,
      { accountId: ACCOUNT, state: { cardPayments: 'active', requirementsDue: 0 } },
      jobs(site),
    ),
  );
  await clientWithGallery();
});

afterAll(async () => {
  await site.close();
  await euro.close();
});

describe('the studio’s lab account and prints (ADR 0055)', () => {
  it('is connected by a sealed key the jobs app checks, and brings the lab’s catalogue', async () => {
    expect(
      await run(kernel.run(commands.print.connect, { sealedKey: 's'.repeat(40) }, site.owner)),
    ).toEqual({ status: 'connecting' });
    expect(
      await codeOf(kernel.run(commands.print.connect, { sealedKey: 's'.repeat(40) }, site.staff)),
    ).toBe('forbidden');
    const job = await run(kernel.run(commands.print.accountJob, {}, jobs(site)));
    expect(job?.sealedKey).toBe('s'.repeat(40));
    expect(job?.webhookRef).toMatch(/^[a-f0-9]{32}$/);
    await run(
      kernel.run(
        commands.print.recordAccount,
        {
          outcome: {
            kind: 'connected',
            subscriptionId: 'sub_1',
            sealedSigningSecret: 'sealed-secret',
            catalogue: [
              {
                productRef: 'lustre-print',
                name: 'Lustre print',
                category: 'prints',
                sizes: [
                  { id: '8x10', label: '8×10', width: 8, height: 10 },
                  { id: '11x14', label: '11×14', width: 11, height: 14 },
                ],
              },
            ],
          },
        },
        jobs(site),
      ),
    );
    const shop = await run(kernel.run(commands.print.shopAdmin, {}, site.owner));
    expect([shop.account?.status, shop.currencyFits, shop.catalogue[0]?.sizes.length]).toEqual([
      'connected',
      true,
      2,
    ]);
  });

  it('sells a print at the studio’s own price, in dollars only, and shows the lab’s price to the admin only', async () => {
    ({ productId } = await run(
      kernel.run(
        commands.print.productAdd,
        { productRef: 'lustre-print', sizeId: '8x10', name: 'Lustre print', priceMinor: 4_000 },
        site.owner,
      ),
    ));
    await run(
      kernel.run(commands.print.recordLabPrice, { productId, labPriceMinor: 1_850 }, jobs(site)),
    );
    const shop = await run(kernel.run(commands.print.shopAdmin, {}, site.owner));
    expect(shop.products.map((p) => [p.priceMinor, p.labPriceMinor, p.suggestedMinor])).toEqual([
      [4_000, 1_850, 3_700],
    ]);
    expect(
      await codeOf(
        euro.kernel.run(
          commands.print.productAdd,
          { productRef: 'lustre-print', sizeId: '8x10', name: 'Lustre print', priceMinor: 4_000 },
          euro.owner,
        ),
      ),
    ).toBe('conflict:currency_not_usd');
    await run(
      kernel.run(
        commands.print.settingsSave,
        { shippingMinor: 900, taxBp: 800, returnAddress: null },
        site.owner,
      ),
    );
  });
});

describe('a print ordered in the portal', () => {
  let orderId: string;
  let checkoutId: string;

  it('is priced from the studio’s rows, and the lab’s price never reaches the portal', async () => {
    const shop = await run(kernel.run(commands.print.shop, { ref }, anna));
    expect(shop.open).toBe(true);
    expect(JSON.stringify(shop)).not.toContain('1850');
    expect(shop.products.map((p) => [p.name, p.sizeLabel, p.priceMinor])).toEqual([
      ['Lustre print', '8×10', 4_000],
    ]);
    const order = (input: Record<string, unknown>) =>
      kernel.run(
        commands.print.order,
        {
          ref,
          photo: photoName,
          product: productId,
          quantity: 2,
          shipTo: address,
          locale: 'en',
          sealedReturn: 'sealed-return-address-for-the-test',
          ...input,
        } as never,
        anna,
      );
    expect(await codeOf(order({ quantity: 21 }))).toBe('invalid_input');
    expect(await codeOf(order({ shipTo: { ...address, state: 'Wien' } }))).toBe('invalid_input');
    ({ orderId, checkoutId } = await run<{ orderId: string; checkoutId: string }>(order({})));
    const checkout = await run(kernel.run(commands.checkout.load, { checkoutId }, jobs(site)));
    // Two prints at $40, $9 shipping, 8 % tax on both: $96.12.
    expect([checkout.amountMinor, checkout.currency, checkout.item, checkout.printOrderId]).toEqual(
      [9_612, 'USD', 'Print: Lustre print 8×10 × 2', orderId],
    );
  });

  it('is placed once, after it is paid, with one key, and goes only forward with what the lab says', async () => {
    expect(await run(kernel.run(commands.print.claim, { orderId }, jobs(site)))).toBeNull();
    const facts: CheckoutFacts = {
      kind: 'checkout',
      sessionId: 'cs_test_print1',
      status: 'complete',
      paymentStatus: 'paid',
      amountTotal: 9_612,
      currency: 'USD',
      paymentIntentId: 'pi_print1',
      studioId: site.studioId,
      documentId: null,
      voucherOrderId: null,
      printOrderId: orderId,
      checkoutId,
    };
    const kept = await run(
      kernel.run(
        commands.stripe.recordEvent,
        { accountId: ACCOUNT, eventId: 'evt_print1', type: 'checkout.session.completed', facts },
        jobs(site),
      ),
    );
    expect(
      await run(kernel.run(commands.stripe.processEvent, { eventId: kept.id ?? '' }, jobs(site))),
    ).toMatchObject({ outcome: 'print_order_paid' });

    const claim = await run(kernel.run(commands.print.claim, { orderId }, jobs(site)));
    expect([claim?.quantity, claim?.idempotencyKey, claim?.originalKey]).toEqual([
      2,
      `print-order:${orderId}`,
      expect.stringMatching(/\/original$/),
    ]);
    await run(
      kernel.run(
        commands.print.recordPlacing,
        { orderId, outcome: { kind: 'placed', submissionId: 'sub_order1', labOrderId: null } },
        jobs(site),
      ),
    );
    expect(await run(kernel.run(commands.print.claim, { orderId }, jobs(site)))).toBeNull();

    const shipped = {
      eventKey: 'sub_order1:ord_1:shipped',
      type: 'shipped' as const,
      orderId,
      submissionId: 'sub_order1',
      labOrderId: 'ord_1',
      carrier: 'UPS',
      trackingNumber: '1Z999',
      trackingUrl: 'https://track.example/1Z999',
    };
    const event = await run(kernel.run(commands.print.recordEvent, { facts: shipped }, jobs(site)));
    expect(
      await run(kernel.run(commands.print.recordEvent, { facts: shipped }, jobs(site))),
    ).toEqual({ eventId: null });
    expect(
      await run(
        kernel.run(commands.print.processEvent, { eventId: event.eventId ?? '' }, jobs(site)),
      ),
    ).toEqual({ outcome: 'shipped' });
    // An "accepted" that arrives late changes nothing.
    expect(
      await run(
        kernel.run(
          commands.print.recordStatus,
          { facts: { ...shipped, eventKey: 'late', type: 'accepted' } },
          jobs(site),
        ),
      ),
    ).toEqual({ outcome: 'nothing_new' });

    const view = await run(kernel.run(commands.print.orderView, { orderId }, anna));
    expect([view.status, view.trackingNumber, view.totalMinor]).toEqual([
      'shipped',
      '1Z999',
      9_612,
    ]);
    const home = await run(kernel.run(commands.portal.home, {}, anna));
    expect(home.prints.map((p) => [p.name, p.status])).toEqual([['Lustre print', 'shipped']]);
    const stranger = asClient(site.studioId, orderId, null);
    expect(await codeOf(kernel.run(commands.print.orderView, { orderId }, stranger))).toBe(
      'not_found:print_order',
    );
    // Placing again is a proposal, and only an order that failed can be placed again.
    expect(
      await codeOf(approve(kernel.run(commands.print.retryPlacing, { orderId }, site.owner))),
    ).toBe('conflict:not_failed');
  });
});
