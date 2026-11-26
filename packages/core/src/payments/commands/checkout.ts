/**
 * What the jobs app asks and records about a checkout (ADR 0051): what to make
 * the Checkout Session with, the session Stripe made, or why it made none; and
 * which checkouts the reconciliation asks Stripe about.
 */
import { CHECKOUT_STATUSES, queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { checkoutKey, platformFeeOf, RECONCILE_AFTER_MS } from '../domain/checkout.ts';

/** What a checkout pays, as its line on Stripe's page reads, and the language of that page. */
async function itemOf(
  tx: StudioTx,
  checkout: {
    documentId: string | null;
    voucherOrderId: string | null;
    printOrderId: string | null;
  },
): Promise<{ item: string; locale: 'de' | 'en' }> {
  const language = (locale: string): 'de' | 'en' => (locale === 'de' ? 'de' : 'en');
  if (checkout.documentId !== null) {
    const invoice = await queries.invoicing.findDocument(tx, checkout.documentId);
    if (invoice?.number == null) throw new CommandError('not_found', 'invoice');
    const locale = language(invoice.locale);
    return { item: `${locale === 'de' ? 'Rechnung' : 'Invoice'} ${invoice.number}`, locale };
  }
  if (checkout.printOrderId !== null) {
    const print = await queries.prints.findPrintOrder(tx, checkout.printOrderId);
    if (print === undefined) throw new CommandError('not_found', 'print_order');
    const locale = language(print.locale);
    return {
      item: `${locale === 'de' ? 'Abzug' : 'Print'}: ${print.name} ${print.sizeLabel} × ${String(print.quantity)}`,
      locale,
    };
  }
  const order =
    checkout.voucherOrderId === null
      ? undefined
      : await queries.vouchers.findOrder(tx, checkout.voucherOrderId);
  if (order === undefined) throw new CommandError('not_found', 'voucher_order');
  const locale = language(order.locale);
  return { item: `${locale === 'de' ? 'Gutschein' : 'Voucher'}: ${order.productName}`, locale };
}

export const checkoutLoad = defineCommand({
  name: 'checkout.load',
  summary:
    'Load what the jobs app makes a Checkout Session with: the amount, the account, and the invoice or voucher order it pays.',
  input: z.strictObject({ checkoutId: z.uuid() }),
  output: z.strictObject({
    status: z.enum(CHECKOUT_STATUSES),
    accountId: z.string().nullable(),
    amountMinor: z.int(),
    currency: z.string(),
    feeMinor: z.int(),
    documentId: z.uuid().nullable(),
    voucherOrderId: z.uuid().nullable(),
    printOrderId: z.uuid().nullable(),
    /** The line on Stripe's page: "Invoice 2026-0001", "Voucher: Family session". */
    item: z.string(),
    locale: z.enum(['de', 'en']),
    sealedReturn: z.string(),
    idempotencyKey: z.string(),
  }),
  permission: 'payments:sync',
  effect: 'read',
  async handler(ctx, { checkoutId }) {
    const checkout = await queries.payments.findCheckout(ctx.tx, checkoutId);
    if (checkout === undefined) throw new CommandError('not_found', 'checkout');
    const { item, locale } = await itemOf(ctx.tx, checkout);
    const account = await queries.payments.findStripeAccount(ctx.tx);
    return {
      status: checkout.status,
      accountId: account?.cardPayments === 'active' ? account.accountId : null,
      amountMinor: checkout.amountMinor,
      currency: checkout.currency,
      feeMinor: platformFeeOf(checkout.amountMinor),
      documentId: checkout.documentId,
      voucherOrderId: checkout.voucherOrderId,
      printOrderId: checkout.printOrderId,
      item,
      locale,
      sealedReturn: checkout.sealedReturn,
      idempotencyKey: checkoutKey(checkout.id),
    };
  },
});

export const checkoutRecordSession = defineCommand({
  name: 'checkout.record-session',
  summary: 'Record the Checkout Session Stripe made for a checkout: the client is sent to it.',
  input: z.strictObject({
    checkoutId: z.uuid(),
    sessionId: z.string().regex(/^cs_[A-Za-z0-9_-]{1,200}$/),
    url: z.url(),
    expiresAt: z.iso.datetime(),
  }),
  output: z.strictObject({ recorded: z.boolean() }),
  permission: 'payments:sync',
  effect: 'write',
  // The session's address is the client's way in to paying: the audit log keeps the id.
  redact: (input) => ({ checkoutId: input.checkoutId, sessionId: input.sessionId }),
  async handler(ctx, input) {
    const recorded = await queries.payments.recordCheckoutSession(
      ctx.tx,
      input.checkoutId,
      { sessionId: input.sessionId, url: input.url, expiresAt: new Date(input.expiresAt) },
      ctx.now,
    );
    ctx.entity('checkout', input.checkoutId);
    return { recorded };
  },
});

export const checkoutRecordFailure = defineCommand({
  name: 'checkout.record-failure',
  summary:
    'Record that no Checkout Session could be made for a checkout, with a code that says why.',
  input: z.strictObject({
    checkoutId: z.uuid(),
    failure: z.enum([
      'stripe_unavailable',
      'stripe_refused',
      'payments_unavailable',
      'no_longer_owed',
    ]),
  }),
  output: z.strictObject({ recorded: z.literal(true) }),
  permission: 'payments:sync',
  effect: 'write',
  async handler(ctx, input) {
    const checkout = await queries.payments.lockCheckout(ctx.tx, input.checkoutId);
    if (checkout?.status === 'requested') {
      await queries.payments.setCheckoutStatus(
        ctx.tx,
        checkout.id,
        { status: 'failed', failure: input.failure },
        ctx.now,
      );
    }
    ctx.entity('checkout', input.checkoutId);
    return { recorded: true as const };
  },
});

export const checkoutsToReconcile = defineCommand({
  name: 'checkout.to-reconcile',
  summary:
    'List the checkouts that have been open a while with no answer from Stripe: the reconciliation asks Stripe about each.',
  input: z.strictObject({}),
  output: z.strictObject({
    accountId: z.string().nullable(),
    checkouts: z.array(z.strictObject({ checkoutId: z.uuid(), sessionId: z.string() })),
  }),
  permission: 'payments:sync',
  effect: 'read',
  async handler(ctx) {
    const account = await queries.payments.findStripeAccount(ctx.tx);
    const before = new Date(ctx.now.getTime() - RECONCILE_AFTER_MS);
    const open = await queries.payments.checkoutsToReconcile(ctx.tx, before);
    return {
      accountId: account?.accountId ?? null,
      checkouts: open.flatMap((checkout) =>
        checkout.sessionId === null
          ? []
          : [{ checkoutId: checkout.id, sessionId: checkout.sessionId }],
      ),
    };
  },
});
