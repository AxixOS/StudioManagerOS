/** The planting attempts of the payment tables (ADR 0051): each must be refused by row-level security. */
import { schema, type Database } from '../src/index.ts';

const PLANTED = '01890000-0000-7000-8000-000000000001';

export const paymentPlantings = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  stripe_accounts: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.stripeAccounts).values({ studioId: B, connectedBy: 'planted' }),
    ),
  checkouts: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.checkouts).values({
        studioId: B,
        documentId: PLANTED,
        amountMinor: 100,
        currency: 'EUR',
        balanceVersion: 0,
        sealedReturn: 'planted',
      }),
    ),
  stripe_events: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.stripeEvents).values({
        studioId: B,
        accountId: 'acct_planted',
        eventId: 'evt_planted',
        type: 'planted',
        facts: {},
      }),
    ),
  refunds: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.refunds).values({
        studioId: B,
        paymentId: PLANTED,
        documentId: PLANTED,
        amountMinor: 100,
        currency: 'EUR',
        approvalId: PLANTED,
        requestedBy: 'planted',
      }),
    ),
  document_shares: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.documentShares)
        .values({ studioId: B, documentId: PLANTED, approvalId: PLANTED, tokenHash: 'planted' }),
    ),
  voucher_products: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.voucherProducts).values({
        studioId: B,
        kind: 'value',
        name: 'planted',
        currency: 'EUR',
        amounts: [5000],
      }),
    ),
  coupons: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.coupons)
        .values({ studioId: B, code: 'PLANTED', kind: 'percent', value: 1000 }),
    ),
  voucher_orders: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.voucherOrders).values({
        studioId: B,
        productId: PLANTED,
        kind: 'value',
        productName: 'planted',
        valueMinor: 5000,
        priceMinor: 5000,
        currency: 'EUR',
        buyerName: 'planted',
        buyerEmail: 'planted@atelier-nord.example',
        locale: 'de',
      }),
    ),
  vouchers: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.vouchers).values({
        studioId: B,
        orderId: PLANTED,
        kind: 'value',
        codeHash: 'planted',
        codeHint: 'PLNT',
        valueMinor: 5000,
        currency: 'EUR',
      }),
    ),
});
