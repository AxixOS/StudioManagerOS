/**
 * The print shop (ADR 0055): the studio's lab account, the lab's catalogue as
 * last read, the prints the studio sells, its terms, the orders, and the
 * lab's events. The lab's price is read here for the admin only.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  checkouts,
  labAccounts,
  labEvents,
  printCatalogue,
  printOrders,
  printProducts,
  printSettings,
  type PrintOrderStatus,
} from '../schema/index.ts';

export type LabAccount = typeof labAccounts.$inferSelect;
export type CatalogueEntry = typeof printCatalogue.$inferSelect;
export type PrintProduct = typeof printProducts.$inferSelect;
export type PrintSettings = typeof printSettings.$inferSelect;
export type PrintOrder = typeof printOrders.$inferSelect;
export type LabEvent = typeof labEvents.$inferSelect;
type Checkout = typeof checkouts.$inferSelect;

// ── The lab account ─────────────────────────────────────────────────────────

export async function findLabAccount(tx: StudioTx): Promise<LabAccount | undefined> {
  const rows = await tx.select().from(labAccounts).where(eq(labAccounts.lab, 'whcc')).limit(1);
  return rows[0];
}

/** Records a key that was typed: a new account, or a new key for the one there, connecting again. */
export async function saveLabKey(
  tx: StudioTx,
  account: { studioId: string; sealedKey: string; webhookRef: string; connectedBy: string },
  now: Date,
): Promise<LabAccount> {
  const rows = await tx
    .insert(labAccounts)
    .values({ ...account, lab: 'whcc', status: 'connecting' })
    .onConflictDoUpdate({
      target: [labAccounts.studioId, labAccounts.lab],
      set: {
        sealedKey: account.sealedKey,
        connectedBy: account.connectedBy,
        status: 'connecting',
        failure: null,
        updatedAt: now,
      },
    })
    .returning();
  return rows[0] as LabAccount;
}

export async function setLabAccount(
  tx: StudioTx,
  change: Partial<
    Pick<
      LabAccount,
      | 'status'
      | 'failure'
      | 'subscriptionId'
      | 'sealedSigningSecret'
      | 'connectedAt'
      | 'catalogueReadAt'
    >
  >,
  now: Date,
): Promise<void> {
  await tx
    .update(labAccounts)
    .set({ ...change, updatedAt: now })
    .where(eq(labAccounts.lab, 'whcc'));
}

// ── The catalogue ───────────────────────────────────────────────────────────

/** What the lab offers now, in place of what it offered before. */
export async function replaceCatalogue(
  tx: StudioTx,
  studioId: string,
  entries: { productRef: string; name: string; category: string | null; sizes: unknown }[],
  now: Date,
): Promise<void> {
  await tx.delete(printCatalogue).where(eq(printCatalogue.lab, 'whcc'));
  if (entries.length === 0) return;
  await tx
    .insert(printCatalogue)
    .values(entries.map((entry) => ({ ...entry, studioId, lab: 'whcc', readAt: now })));
}

export async function listCatalogue(tx: StudioTx): Promise<CatalogueEntry[]> {
  return tx.select().from(printCatalogue).orderBy(asc(printCatalogue.name));
}

export async function findCatalogueEntry(
  tx: StudioTx,
  productRef: string,
): Promise<CatalogueEntry | undefined> {
  const rows = await tx
    .select()
    .from(printCatalogue)
    .where(eq(printCatalogue.productRef, productRef))
    .limit(1);
  return rows[0];
}

// ── The studio's prints ─────────────────────────────────────────────────────

export async function listPrintProducts(
  tx: StudioTx,
  options: { onSaleOnly: boolean },
): Promise<PrintProduct[]> {
  return tx
    .select()
    .from(printProducts)
    .where(
      and(
        isNull(printProducts.deletedAt),
        options.onSaleOnly ? eq(printProducts.onSale, true) : undefined,
      ),
    )
    .orderBy(asc(printProducts.position), asc(printProducts.createdAt));
}

export async function findPrintProduct(
  tx: StudioTx,
  id: string,
): Promise<PrintProduct | undefined> {
  const rows = await tx.select().from(printProducts).where(eq(printProducts.id, id)).limit(1);
  return rows[0];
}

export async function insertPrintProduct(
  tx: StudioTx,
  product: typeof printProducts.$inferInsert,
): Promise<PrintProduct> {
  const rows = await tx.insert(printProducts).values(product).returning();
  return rows[0] as PrintProduct;
}

export async function updatePrintProduct(
  tx: StudioTx,
  id: string,
  change: Partial<
    Pick<
      PrintProduct,
      'name' | 'priceMinor' | 'labPriceMinor' | 'labPriceAt' | 'onSale' | 'deletedAt'
    >
  >,
  now: Date,
): Promise<void> {
  await tx
    .update(printProducts)
    .set({ ...change, updatedAt: now })
    .where(eq(printProducts.id, id));
}

// ── The studio's terms ──────────────────────────────────────────────────────

export async function findPrintSettings(tx: StudioTx): Promise<PrintSettings | undefined> {
  const rows = await tx.select().from(printSettings).limit(1);
  return rows[0];
}

export async function savePrintSettings(
  tx: StudioTx,
  settings: { studioId: string; shippingMinor: number; taxBp: number; returnAddress: unknown },
  now: Date,
): Promise<void> {
  await tx
    .insert(printSettings)
    .values({ ...settings, updatedAt: now })
    .onConflictDoUpdate({
      target: [printSettings.studioId],
      set: {
        shippingMinor: settings.shippingMinor,
        taxBp: settings.taxBp,
        returnAddress: settings.returnAddress,
        updatedAt: now,
      },
    });
}

// ── Orders ──────────────────────────────────────────────────────────────────

export async function insertPrintOrder(
  tx: StudioTx,
  order: typeof printOrders.$inferInsert,
): Promise<PrintOrder> {
  const rows = await tx.insert(printOrders).values(order).returning();
  return rows[0] as PrintOrder;
}

export async function findPrintOrder(tx: StudioTx, id: string): Promise<PrintOrder | undefined> {
  const rows = await tx.select().from(printOrders).where(eq(printOrders.id, id)).limit(1);
  return rows[0];
}

export async function lockPrintOrder(tx: StudioTx, id: string): Promise<PrintOrder | undefined> {
  const rows = await tx
    .select()
    .from(printOrders)
    .where(eq(printOrders.id, id))
    .limit(1)
    .for('update');
  return rows[0];
}

export async function setPrintOrder(
  tx: StudioTx,
  id: string,
  change: Partial<
    Pick<
      PrintOrder,
      | 'status'
      | 'labBuildId'
      | 'submissionId'
      | 'labOrderId'
      | 'carrier'
      | 'trackingNumber'
      | 'trackingUrl'
      | 'failure'
      | 'paidAt'
      | 'placedAt'
      | 'shippedAt'
    >
  >,
  now: Date,
): Promise<void> {
  await tx
    .update(printOrders)
    .set({ ...change, updatedAt: now })
    .where(eq(printOrders.id, id));
}

/**
 * Claims a paid order for placing: only one claim ever wins, and only an
 * order that is paid, or failed before and asked for again, can be claimed.
 */
export async function claimForPlacing(
  tx: StudioTx,
  id: string,
  from: PrintOrderStatus[],
  now: Date,
): Promise<PrintOrder | undefined> {
  const rows = await tx
    .update(printOrders)
    .set({ status: 'placing', failure: null, updatedAt: now })
    .where(and(eq(printOrders.id, id), inArray(printOrders.status, from)))
    .returning();
  return rows[0];
}

export async function ordersOfViewer(tx: StudioTx, viewerId: string): Promise<PrintOrder[]> {
  return tx
    .select()
    .from(printOrders)
    .where(
      and(eq(printOrders.viewerId, viewerId), sql`${printOrders.status} <> 'awaiting_payment'`),
    )
    .orderBy(desc(printOrders.createdAt))
    .limit(100);
}

/** The studio's print orders, newest first, for the admin. Orders never paid are left out. */
export async function listPrintOrders(tx: StudioTx): Promise<PrintOrder[]> {
  return tx
    .select()
    .from(printOrders)
    .where(sql`${printOrders.status} <> 'awaiting_payment'`)
    .orderBy(desc(printOrders.createdAt))
    .limit(200);
}

/** Orders still on their way: paid but not placed, or placed and not yet shipped. */
export async function openPrintOrders(tx: StudioTx): Promise<PrintOrder[]> {
  return tx
    .select()
    .from(printOrders)
    .where(inArray(printOrders.status, ['paid', 'placing', 'placed', 'accepted']));
}

export async function orderBySubmission(
  tx: StudioTx,
  submissionId: string,
): Promise<PrintOrder | undefined> {
  const rows = await tx
    .select()
    .from(printOrders)
    .where(eq(printOrders.submissionId, submissionId))
    .limit(1);
  return rows[0];
}

/** The newest checkout of a print order: the one its page waits for. */
export async function checkoutOfPrintOrder(
  tx: StudioTx,
  printOrderId: string,
): Promise<Checkout | undefined> {
  const rows = await tx
    .select()
    .from(checkouts)
    .where(eq(checkouts.printOrderId, printOrderId))
    .orderBy(desc(checkouts.createdAt))
    .limit(1);
  return rows[0];
}

// ── The lab's events ────────────────────────────────────────────────────────

/** Keeps an event once. Answers its id, or `undefined` when it was kept before. */
export async function keepLabEvent(
  tx: StudioTx,
  event: { studioId: string; eventKey: string; type: string; facts: unknown },
): Promise<string | undefined> {
  const rows = await tx
    .insert(labEvents)
    .values({ ...event, lab: 'whcc' })
    .onConflictDoNothing({ target: [labEvents.studioId, labEvents.lab, labEvents.eventKey] })
    .returning({ id: labEvents.id });
  return rows[0]?.id;
}

export async function findLabEvent(tx: StudioTx, id: string): Promise<LabEvent | undefined> {
  const rows = await tx.select().from(labEvents).where(eq(labEvents.id, id)).limit(1);
  return rows[0];
}

export async function markLabEventProcessed(
  tx: StudioTx,
  id: string,
  outcome: string,
  now: Date,
): Promise<void> {
  await tx
    .update(labEvents)
    .set({ processedAt: now, outcome })
    .where(and(eq(labEvents.id, id), isNull(labEvents.processedAt)));
}
