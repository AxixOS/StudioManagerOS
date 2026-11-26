/**
 * The print shop's rows of a fixture studio (ADR 0055): a connected lab
 * account, a catalogue entry, a print on sale, the studio's terms, a shipped
 * order paid through a checkout, and the lab's event about it.
 */
import { randomBytes } from 'node:crypto';
import { queries, type StudioTx } from '../src/index.ts';

export async function fixturePrints(
  tx: StudioTx,
  f: {
    studioId: string;
    slug: string;
    galleryId: string;
    viewerId: string;
    assetId: string;
    now: Date;
  },
): Promise<void> {
  await queries.prints.saveLabKey(
    tx,
    {
      studioId: f.studioId,
      sealedKey: `sealed-fixture-key-${f.slug}`,
      webhookRef: randomBytes(16).toString('hex'),
      connectedBy: 'fixture',
    },
    f.now,
  );
  await queries.prints.setLabAccount(
    tx,
    { status: 'connected', connectedAt: f.now, subscriptionId: 'sub_fixture' },
    f.now,
  );
  await queries.prints.replaceCatalogue(
    tx,
    f.studioId,
    [
      {
        productRef: 'fixture-print',
        name: 'Fixture print',
        category: 'prints',
        sizes: [{ id: '8x10', label: '8×10', width: 8, height: 10 }],
      },
    ],
    f.now,
  );
  const product = await queries.prints.insertPrintProduct(tx, {
    studioId: f.studioId,
    lab: 'whcc',
    productRef: 'fixture-print',
    sizeId: '8x10',
    name: 'Fixture print',
    sizeLabel: '8×10',
    priceMinor: 4_000,
    currency: 'USD',
    labPriceMinor: 1_800,
    labPriceAt: f.now,
  });
  await queries.prints.savePrintSettings(
    tx,
    { studioId: f.studioId, shippingMinor: 900, taxBp: 800, returnAddress: null },
    f.now,
  );
  const order = await queries.prints.insertPrintOrder(tx, {
    studioId: f.studioId,
    galleryId: f.galleryId,
    viewerId: f.viewerId,
    assetId: f.assetId,
    productId: product.id,
    lab: 'whcc',
    productRef: 'fixture-print',
    sizeId: '8x10',
    name: 'Fixture print',
    sizeLabel: '8×10',
    quantity: 2,
    unitMinor: 4_000,
    shippingMinor: 900,
    taxBp: 800,
    taxMinor: 712,
    totalMinor: 9_612,
    currency: 'USD',
    shipTo: {
      name: `Client of ${f.slug}`,
      addr1: '1 Main St',
      city: 'Springfield',
      state: 'IL',
      zip: '62701',
    },
    locale: 'en',
  });
  await queries.payments.insertCheckout(tx, {
    studioId: f.studioId,
    printOrderId: order.id,
    amountMinor: 9_612,
    currency: 'USD',
    balanceVersion: 0,
    sealedReturn: 'fixture-return',
  });
  await queries.prints.setPrintOrder(
    tx,
    order.id,
    {
      status: 'shipped',
      submissionId: `sub-${f.slug}`,
      paidAt: f.now,
      placedAt: f.now,
      shippedAt: f.now,
    },
    f.now,
  );
  await queries.prints.keepLabEvent(tx, {
    studioId: f.studioId,
    eventKey: `fixture-${f.slug}-shipped`,
    type: 'order.shipped',
    facts: { submissionId: `sub-${f.slug}` },
  });
}
