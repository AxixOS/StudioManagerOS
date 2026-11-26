/**
 * A client's link to an invoice, on the studio's own site (ADR 0051). The
 * token opens one issued invoice of one studio: the client reads it, sees what
 * is still owed, and presses "Pay". Pressing records a checkout for the
 * balance as it is now; the jobs app makes the Checkout Session. What the page
 * says after paying is read from the ledger, never from the address it came
 * back on.
 */
import { CHECKOUT_STATUSES, queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { snapshotSchema } from '../../invoicing/domain/snapshot.ts';
import { hashShareToken, minimumCharge, SHARE_TOKEN } from '../domain/checkout.ts';
import { balanceOf, takesCards } from './ledger.ts';

const token = z.string().regex(SHARE_TOKEN, 'link_invalid');

async function openInvoice(tx: StudioTx, value: string) {
  const document = await queries.shares.documentByShareToken(tx, hashShareToken(value));
  if (document?.kind !== 'invoice') throw new CommandError('not_found', 'invoice');
  return document;
}

export const invoiceShared = defineCommand({
  name: 'invoice.shared',
  summary:
    'Show a client the invoice their link opens: the document, what is still owed, and whether it can be paid by card.',
  input: z.strictObject({ token, checkoutId: z.uuid().optional() }),
  output: z.strictObject({
    snapshot: snapshotSchema,
    balanceMinor: z.int(),
    status: z.enum(['paid', 'partially_paid', 'unpaid', 'credited']),
    /** Whether the page offers "Pay": the studio takes cards, and the balance is one Stripe takes. */
    payable: z.boolean(),
    /** The checkout the client came back from, if they did. */
    checkout: z
      .strictObject({
        status: z.enum(CHECKOUT_STATUSES),
        /** Stripe's page, while the session is open: where the client is sent. */
        url: z.url().nullable(),
      })
      .nullable(),
  }),
  permission: 'invoicing:read',
  effect: 'read',
  exposure: { site: true },
  async handler(ctx, input) {
    const invoice = await openInvoice(ctx.tx, input.token);
    const state = await balanceOf(ctx.tx, ctx.studioId, invoice, ctx.now);
    const checkout =
      input.checkoutId === undefined
        ? undefined
        : await queries.payments.findCheckout(ctx.tx, input.checkoutId);
    return {
      snapshot: snapshotSchema.parse(invoice.snapshot),
      balanceMinor: state.balanceMinor,
      status: state.status,
      payable:
        state.balanceMinor >= minimumCharge(invoice.currency) &&
        (await takesCards(ctx.tx)) !== undefined,
      checkout:
        checkout === undefined || checkout.documentId !== invoice.id
          ? null
          : {
              status: checkout.status,
              url:
                checkout.status === 'open' &&
                (checkout.expiresAt?.getTime() ?? 0) > ctx.now.getTime()
                  ? checkout.url
                  : null,
            },
    };
  },
});

export const invoiceCheckout = defineCommand({
  name: 'invoice.checkout',
  summary:
    'A client pressed "Pay" on their invoice: record a checkout for the balance as it is now, or find the one already open for it.',
  input: z.strictObject({
    token,
    /** Where Stripe sends the client back to, sealed by the site: it carries the client's link. */
    sealedReturn: z.string().min(20).max(4_000),
  }),
  output: z.strictObject({ checkoutId: z.uuid() }),
  permission: 'invoicing:edit',
  effect: 'write',
  exposure: { siteForm: true },
  async handler(ctx, input) {
    const found = await openInvoice(ctx.tx, input.token);
    // Two presses take turns, so they find one checkout between them.
    const invoice = await queries.payments.lockDocument(ctx.tx, found.id);
    if (invoice === undefined) throw new CommandError('not_found', 'invoice');
    if ((await takesCards(ctx.tx)) === undefined) {
      throw new CommandError('conflict', 'payments_unavailable');
    }
    const state = await balanceOf(ctx.tx, ctx.studioId, invoice, ctx.now);
    if (state.balanceMinor < minimumCharge(invoice.currency)) {
      throw new CommandError('conflict', 'nothing_to_pay');
    }
    const version = await queries.payments.ledgerVersion(ctx.tx, invoice.id);
    const open = await queries.payments.liveCheckoutFor(ctx.tx, invoice.id, version, ctx.now);
    if (open !== undefined) return { checkoutId: open.id };
    const checkout = await queries.payments.insertCheckout(ctx.tx, {
      studioId: ctx.studioId,
      documentId: invoice.id,
      amountMinor: state.balanceMinor,
      currency: invoice.currency,
      balanceVersion: version,
      sealedReturn: input.sealedReturn,
    });
    await ctx.emit('payments/checkout.requested', {
      studioId: ctx.studioId,
      checkoutId: checkout.id,
    });
    return { checkoutId: checkout.id };
  },
});
