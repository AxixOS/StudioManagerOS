/**
 * Payments through Stripe (ADRs 0009, 0051): the studio's account, the
 * checkouts clients asked for, the events Stripe sent, refunds, and the
 * client's link to an invoice. Recording a payment itself is the invoicing
 * ledger's (`invoicing.insertPayment`).
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  checkouts,
  documents,
  invoiceSettings,
  payments,
  refunds,
  stripeAccounts,
  stripeEvents,
  type CardPaymentState,
  type CheckoutStatus,
  type RefundStatus,
} from '../schema/index.ts';

export type StripeAccount = typeof stripeAccounts.$inferSelect;
export type Checkout = typeof checkouts.$inferSelect;
export type StripeEvent = typeof stripeEvents.$inferSelect;
export type Refund = typeof refunds.$inferSelect;

// ── The studio's account ────────────────────────────────────────────────────

export async function findStripeAccount(tx: StudioTx): Promise<StripeAccount | undefined> {
  const rows = await tx.select().from(stripeAccounts).limit(1);
  return rows[0];
}

/** A person asked to connect, or to go on with onboarding: a job makes the link. */
export async function requestOnboardingLink(
  tx: StudioTx,
  input: { studioId: string; connectedBy: string; now: Date },
): Promise<StripeAccount> {
  const rows = await tx
    .insert(stripeAccounts)
    .values({
      studioId: input.studioId,
      connectedBy: input.connectedBy,
      linkRequestedAt: input.now,
    })
    .onConflictDoUpdate({
      target: stripeAccounts.studioId,
      set: {
        linkRequestedAt: input.now,
        onboardingUrl: null,
        onboardingUrlExpiresAt: null,
        failure: null,
        updatedAt: input.now,
      },
    })
    .returning();
  return rows[0] as StripeAccount;
}

export async function recordStripeAccountId(
  tx: StudioTx,
  accountId: string,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(stripeAccounts)
    .set({ accountId, updatedAt: now })
    .where(isNull(stripeAccounts.accountId))
    .returning({ id: stripeAccounts.id });
  return rows.length > 0;
}

export async function recordOnboardingLink(
  tx: StudioTx,
  link: { url: string; expiresAt: Date },
  now: Date,
): Promise<void> {
  await tx.update(stripeAccounts).set({
    onboardingUrl: link.url,
    onboardingUrlExpiresAt: link.expiresAt,
    linkRequestedAt: null,
    failure: null,
    updatedAt: now,
  });
}

/** The owner was sent to the link: it opens once, so it is forgotten. */
export async function forgetOnboardingLink(tx: StudioTx, now: Date): Promise<void> {
  await tx
    .update(stripeAccounts)
    .set({ onboardingUrl: null, onboardingUrlExpiresAt: null, updatedAt: now });
}

export async function recordAccountState(
  tx: StudioTx,
  state: { cardPayments: CardPaymentState; requirementsDue: number },
  now: Date,
): Promise<void> {
  await tx.update(stripeAccounts).set({ ...state, failure: null, checkedAt: now, updatedAt: now });
}

export async function recordStripeFailure(tx: StudioTx, failure: string, now: Date): Promise<void> {
  await tx
    .update(stripeAccounts)
    .set({ failure, linkRequestedAt: null, checkedAt: now, updatedAt: now });
}

// ── Checkouts ───────────────────────────────────────────────────────────────

/** A checkout still good for this balance: asked for, or open and not expired. */
export async function liveCheckoutFor(
  tx: StudioTx,
  documentId: string,
  balanceVersion: number,
  now: Date,
): Promise<Checkout | undefined> {
  const rows = await tx
    .select()
    .from(checkouts)
    .where(
      and(
        eq(checkouts.documentId, documentId),
        eq(checkouts.balanceVersion, balanceVersion),
        inArray(checkouts.status, ['requested', 'open']),
        sql`(${checkouts.expiresAt} is null or ${checkouts.expiresAt} > ${now.toISOString()}::timestamptz)`,
      ),
    )
    .orderBy(asc(checkouts.createdAt))
    .limit(1);
  return rows[0];
}

export async function insertCheckout(
  tx: StudioTx,
  checkout: typeof checkouts.$inferInsert,
): Promise<Checkout> {
  const rows = await tx.insert(checkouts).values(checkout).returning();
  return rows[0] as Checkout;
}

export async function findCheckout(tx: StudioTx, id: string): Promise<Checkout | undefined> {
  const rows = await tx.select().from(checkouts).where(eq(checkouts.id, id)).limit(1);
  return rows[0];
}

/** The checkout with a row lock: one event at a time decides what becomes of it. */
export async function lockCheckout(tx: StudioTx, id: string): Promise<Checkout | undefined> {
  const rows = await tx.select().from(checkouts).where(eq(checkouts.id, id)).for('update');
  return rows[0];
}

export async function recordCheckoutSession(
  tx: StudioTx,
  id: string,
  session: { sessionId: string; url: string; expiresAt: Date },
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(checkouts)
    .set({ ...session, status: 'open', updatedAt: now })
    .where(and(eq(checkouts.id, id), eq(checkouts.status, 'requested')))
    .returning({ id: checkouts.id });
  return rows.length > 0;
}

export async function setCheckoutStatus(
  tx: StudioTx,
  id: string,
  change: {
    status: CheckoutStatus;
    sessionId?: string;
    failure?: string | null;
    paymentIntentId?: string | null;
    paymentId?: string;
  },
  now: Date,
): Promise<void> {
  await tx
    .update(checkouts)
    .set({ ...change, updatedAt: now })
    .where(eq(checkouts.id, id));
}

/** The checkout a payment came from, for its payment intent. */
/** The latest checkout of a voucher order (ADR 0052). */
export async function checkoutOfVoucherOrder(
  tx: StudioTx,
  voucherOrderId: string,
): Promise<Checkout | undefined> {
  const rows = await tx
    .select()
    .from(checkouts)
    .where(eq(checkouts.voucherOrderId, voucherOrderId))
    .orderBy(desc(checkouts.createdAt))
    .limit(1);
  return rows[0];
}

/** The paid checkout of a voucher order, for its payment intent (ADR 0052). */
export async function paidCheckoutOfVoucherOrder(
  tx: StudioTx,
  voucherOrderId: string,
): Promise<Checkout | undefined> {
  const rows = await tx
    .select()
    .from(checkouts)
    .where(and(eq(checkouts.voucherOrderId, voucherOrderId), eq(checkouts.status, 'paid')))
    .limit(1);
  return rows[0];
}

export async function checkoutOfPayment(
  tx: StudioTx,
  paymentId: string,
): Promise<Checkout | undefined> {
  const rows = await tx.select().from(checkouts).where(eq(checkouts.paymentId, paymentId)).limit(1);
  return rows[0];
}

/** Open checkouts older than `before`: the reconciliation asks Stripe about each. */
export async function checkoutsToReconcile(tx: StudioTx, before: Date): Promise<Checkout[]> {
  return tx
    .select()
    .from(checkouts)
    .where(
      and(
        eq(checkouts.status, 'open'),
        isNotNull(checkouts.sessionId),
        lt(checkouts.createdAt, before),
      ),
    )
    .orderBy(asc(checkouts.createdAt))
    .limit(100);
}

// ── Events from Stripe ──────────────────────────────────────────────────────

/** Keeps an event once: `undefined` when it was kept before. */
export async function insertStripeEvent(
  tx: StudioTx,
  event: typeof stripeEvents.$inferInsert,
): Promise<StripeEvent | undefined> {
  const rows = await tx.insert(stripeEvents).values(event).onConflictDoNothing().returning();
  return rows[0];
}

export async function findStripeEvent(tx: StudioTx, id: string): Promise<StripeEvent | undefined> {
  const rows = await tx.select().from(stripeEvents).where(eq(stripeEvents.id, id)).for('update');
  return rows[0];
}

export async function markEventProcessed(
  tx: StudioTx,
  id: string,
  outcome: string,
  now: Date,
): Promise<void> {
  await tx.update(stripeEvents).set({ processedAt: now, outcome }).where(eq(stripeEvents.id, id));
}

// ── Refunds ─────────────────────────────────────────────────────────────────

export async function insertRefund(
  tx: StudioTx,
  refund: typeof refunds.$inferInsert,
): Promise<Refund> {
  const rows = await tx.insert(refunds).values(refund).returning();
  return rows[0] as Refund;
}

export async function lockRefund(tx: StudioTx, id: string): Promise<Refund | undefined> {
  const rows = await tx.select().from(refunds).where(eq(refunds.id, id)).for('update');
  return rows[0];
}

export async function refundByStripeId(
  tx: StudioTx,
  stripeRefundId: string,
): Promise<Refund | undefined> {
  const rows = await tx
    .select()
    .from(refunds)
    .where(eq(refunds.stripeRefundId, stripeRefundId))
    .for('update');
  return rows[0];
}

/** Refunds of a voucher order that did not fail: one is enough (ADR 0052). */
export async function liveRefundsOfVoucherOrder(
  tx: StudioTx,
  voucherOrderId: string,
): Promise<number> {
  const rows = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(refunds)
    .where(and(eq(refunds.voucherOrderId, voucherOrderId), sql`${refunds.status} <> 'failed'`));
  return rows[0]?.count ?? 0;
}

export async function refundsOf(tx: StudioTx, documentId: string): Promise<Refund[]> {
  return tx
    .select()
    .from(refunds)
    .where(eq(refunds.documentId, documentId))
    .orderBy(asc(refunds.createdAt), asc(refunds.id));
}

/** What is given back of a payment, or on its way: everything but failed refunds. */
export async function refundedOf(tx: StudioTx, paymentId: string): Promise<number> {
  const rows = await tx
    .select({ total: sql<number>`coalesce(sum(${refunds.amountMinor}), 0)::int` })
    .from(refunds)
    .where(and(eq(refunds.paymentId, paymentId), sql`${refunds.status} <> 'failed'`));
  return rows[0]?.total ?? 0;
}

export async function setRefund(
  tx: StudioTx,
  id: string,
  change: {
    status: RefundStatus;
    stripeRefundId?: string;
    creditNoteId?: string;
    failure?: string | null;
    settledAt?: Date;
  },
): Promise<void> {
  await tx.update(refunds).set(change).where(eq(refunds.id, id));
}

// ── The ledger, as payments need it ─────────────────────────────────────────

/**
 * How many times the balance of an invoice has changed: payments, their
 * reversals, credit notes and refunds. A checkout belongs to one version, so a
 * session made for an older balance is never reused (ADR 0051).
 */
export async function ledgerVersion(tx: StudioTx, documentId: string): Promise<number> {
  const rows = await tx.execute<{ version: number }>(sql`
    select (
      (select count(*) + count(p.reversed_at) from payments p where p.document_id = ${documentId})
      + (select count(*) from documents n where n.corrects_id = ${documentId} and n.status = 'issued')
      + (select count(*) from refunds r where r.document_id = ${documentId} and r.status = 'succeeded')
    )::int as version`);
  return rows.rows[0]?.version ?? 0;
}

/** A row lock on a document, so two requests about it take turns. */
export async function lockDocument(
  tx: StudioTx,
  documentId: string,
): Promise<typeof documents.$inferSelect | undefined> {
  const rows = await tx.select().from(documents).where(eq(documents.id, documentId)).for('update');
  return rows[0];
}

export async function findPayment(
  tx: StudioTx,
  id: string,
): Promise<typeof payments.$inferSelect | undefined> {
  const rows = await tx.select().from(payments).where(eq(payments.id, id)).limit(1);
  return rows[0];
}

/** A receipt went out for a payment: recorded once. */
export async function markReceiptSent(tx: StudioTx, id: string, now: Date): Promise<boolean> {
  const rows = await tx
    .update(payments)
    .set({ receiptSentAt: now })
    .where(and(eq(payments.id, id), isNull(payments.receiptSentAt)))
    .returning({ id: payments.id });
  return rows.length > 0;
}

/** The payment recorded for a checkout's session, if any: the second event finds it. */
export async function paymentForSession(
  tx: StudioTx,
  sessionId: string,
): Promise<typeof payments.$inferSelect | undefined> {
  const rows = await tx
    .select()
    .from(payments)
    .where(and(eq(payments.source, 'stripe'), eq(payments.reference, sessionId)))
    .limit(1);
  return rows[0];
}

/** Switches receipts on under a standing approval, or off with `null`. */
export async function setReceiptsApproval(
  tx: StudioTx,
  approvalId: string | null,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(invoiceSettings)
    .set({ receiptsApprovalId: approvalId, updatedAt: now })
    .returning({ id: invoiceSettings.id });
  return rows.length > 0;
}
