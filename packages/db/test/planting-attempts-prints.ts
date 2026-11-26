/** The planting attempts of the print shop's tables (ADR 0055): each must be refused by row-level security. */
import { schema, type Database } from '../src/index.ts';

const PLANTED = '01890000-0000-7000-8000-000000000001';

export const printPlantings = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  lab_accounts: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.labAccounts).values({
        studioId: B,
        sealedKey: 'planted',
        webhookRef: 'b'.repeat(32),
        connectedBy: 'planted',
      }),
    ),
  print_catalogue: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.printCatalogue).values({
        studioId: B,
        lab: 'whcc',
        productRef: 'planted',
        name: 'planted',
        sizes: [],
        readAt: new Date(),
      }),
    ),
  print_products: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.printProducts).values({
        studioId: B,
        lab: 'whcc',
        productRef: 'planted',
        sizeId: 'planted',
        name: 'planted',
        sizeLabel: '8x10',
        priceMinor: 100,
        currency: 'USD',
      }),
    ),
  print_settings: () =>
    db.withStudio(A, (tx) => tx.insert(schema.printSettings).values({ studioId: B })),
  print_orders: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.printOrders).values({
        studioId: B,
        galleryId: PLANTED,
        viewerId: PLANTED,
        assetId: PLANTED,
        productId: PLANTED,
        lab: 'whcc',
        productRef: 'planted',
        sizeId: 'planted',
        name: 'planted',
        sizeLabel: '8x10',
        quantity: 1,
        unitMinor: 100,
        shippingMinor: 0,
        taxBp: 0,
        taxMinor: 0,
        totalMinor: 100,
        currency: 'USD',
        shipTo: {},
        locale: 'en',
      }),
    ),
  lab_events: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.labEvents).values({
        studioId: B,
        lab: 'whcc',
        eventKey: 'planted',
        type: 'order.shipped',
        facts: {},
      }),
    ),
});
