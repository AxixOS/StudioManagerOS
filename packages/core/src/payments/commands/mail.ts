/**
 * What goes to a client by email about money (ADR 0051): an issued invoice
 * with its link to pay it, sent when a person approves it; and, where a studio
 * switched them on, a receipt for each payment through Stripe. The jobs app
 * sends first and records after, and records each one once.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { DEFAULT_SETTINGS } from '../../invoicing/commands/settings.ts';
import { snapshotSchema } from '../../invoicing/domain/snapshot.ts';
import { balanceOf } from './ledger.ts';

export const documentSend = defineCommand({
  name: 'document.send',
  summary:
    'Email an issued invoice to its client, with a link on the studio’s site to read it and pay it by card.',
  input: z.strictObject({ documentId: z.uuid() }),
  output: z.strictObject({ sending: z.literal(true) }),
  permission: 'invoicing:send',
  effect: 'send',
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  // A week, as issuing: an invoice is often looked at once more before it goes.
  proposalTtlSeconds: 7 * 24 * 3600,
  async preview(ctx, { documentId }) {
    const invoice = await queries.invoicing.findDocument(ctx.tx, documentId);
    if (invoice?.kind !== 'invoice' || invoice.status !== 'issued') {
      throw new CommandError('not_found', 'invoice');
    }
    const snapshot = snapshotSchema.parse(invoice.snapshot);
    if (snapshot.buyer.email === null) {
      throw new CommandError('invalid_input', 'client_has_no_email', [
        { path: 'documentId', code: 'client_has_no_email' },
      ]);
    }
    const state = await balanceOf(ctx.tx, ctx.studioId, invoice, ctx.now);
    return {
      facts: [
        { key: 'invoice', value: snapshot.number ?? '' },
        { key: 'to', value: snapshot.buyer.email },
        { key: 'balance', value: `${String(state.balanceMinor)} ${invoice.currency}` },
      ],
    };
  },
  async handler(ctx, { documentId }) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    const invoice = await queries.invoicing.findDocument(ctx.tx, documentId);
    if (invoice?.kind !== 'invoice' || invoice.status !== 'issued') {
      throw new CommandError('not_found', 'invoice');
    }
    if (snapshotSchema.parse(invoice.snapshot).buyer.email === null) {
      throw new CommandError('invalid_input', 'client_has_no_email');
    }
    const share = await queries.shares.startShare(ctx.tx, {
      studioId: ctx.studioId,
      documentId,
      approvalId: ctx.approvalId,
    });
    ctx.entity('document', documentId);
    ctx.entity('document-share', share.id);
    await ctx.emit('document/send.approved', { studioId: ctx.studioId, documentId });
    return { sending: true as const };
  },
});

export const documentShareMail = defineCommand({
  name: 'document.share-mail',
  summary:
    'Load what the email with an invoice’s link says, and the share and approval its link is made from.',
  input: z.strictObject({ documentId: z.uuid() }),
  output: z.strictObject({
    /** False when there is nothing to send: sent already, or no longer issued. */
    deliverable: z.boolean(),
    shareId: z.uuid().nullable(),
    approvalId: z.uuid().nullable(),
    studioHost: z.string().nullable(),
    snapshot: snapshotSchema.nullable(),
    balanceMinor: z.int(),
  }),
  permission: 'invoicing:share',
  effect: 'read',
  async handler(ctx, { documentId }) {
    const share = await queries.shares.findShare(ctx.tx, documentId);
    const invoice = await queries.invoicing.findDocument(ctx.tx, documentId);
    if (share === undefined || share.sentAt !== null || invoice?.status !== 'issued') {
      return {
        deliverable: false,
        shareId: null,
        approvalId: null,
        studioHost: null,
        snapshot: null,
        balanceMinor: 0,
      };
    }
    return {
      deliverable: true,
      shareId: share.id,
      approvalId: share.approvalId,
      studioHost: (await queries.site.findPrimaryHost(ctx.tx)) ?? null,
      snapshot: snapshotSchema.parse(invoice.snapshot),
      balanceMinor: (await balanceOf(ctx.tx, ctx.studioId, invoice, ctx.now)).balanceMinor,
    };
  },
});

export const documentShareLink = defineCommand({
  name: 'document.share-link',
  summary:
    'Keep the hash of the link the jobs app made for an invoice: from then on that link opens it, and the one before does not.',
  input: z.strictObject({ shareId: z.uuid(), tokenHash: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),
  output: z.strictObject({ kept: z.boolean() }),
  permission: 'invoicing:share',
  effect: 'write',
  // A hash, but of the client's key: the audit log keeps that a link was made.
  redact: (input) => ({ shareId: input.shareId }),
  async handler(ctx, { shareId, tokenHash }) {
    ctx.entity('document-share', shareId);
    return { kept: await queries.shares.setShareToken(ctx.tx, shareId, tokenHash) };
  },
});

export const documentMarkShared = defineCommand({
  name: 'document.mark-shared',
  summary: 'Record that an invoice’s email with its link went out. Once.',
  input: z.strictObject({ shareId: z.uuid() }),
  output: z.strictObject({ recorded: z.boolean() }),
  permission: 'invoicing:share',
  effect: 'write',
  async handler(ctx, { shareId }) {
    ctx.entity('document-share', shareId);
    return { recorded: await queries.shares.markShareSent(ctx.tx, shareId, ctx.now) };
  },
});

export const paymentsEnableReceipts = defineCommand({
  name: 'payments.enable-receipts',
  summary:
    'Switch receipts on: from then on the jobs app emails each client a receipt for a payment by card.',
  input: z.strictObject({}),
  output: z.strictObject({ receiptsOn: z.literal(true) }),
  permission: 'payments:connect',
  // It lets a job write to clients without asking each time: a person approves it once.
  effect: 'send',
  preview() {
    return Promise.resolve({ facts: [{ key: 'receipts', value: 'card' }] });
  },
  async handler(ctx) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    if (!(await queries.payments.setReceiptsApproval(ctx.tx, ctx.approvalId, ctx.now))) {
      // No settings row yet: write the defaults, then switch on.
      await queries.invoicing.saveInvoiceSettings(ctx.tx, ctx.studioId, DEFAULT_SETTINGS, ctx.now);
      await queries.payments.setReceiptsApproval(ctx.tx, ctx.approvalId, ctx.now);
    }
    return { receiptsOn: true as const };
  },
});

export const paymentsDisableReceipts = defineCommand({
  name: 'payments.disable-receipts',
  summary: 'Switch receipts off. Nothing more is sent; switching them on again needs approval.',
  input: z.strictObject({}),
  output: z.strictObject({ receiptsOn: z.literal(false) }),
  permission: 'payments:connect',
  effect: 'write',
  async handler(ctx) {
    await queries.payments.setReceiptsApproval(ctx.tx, null, ctx.now);
    return { receiptsOn: false as const };
  },
});

export const paymentReceipt = defineCommand({
  name: 'payment.receipt',
  summary:
    'Load the receipt for a payment by card, if receipts are on and it has not gone out: under which approval, and what it says.',
  input: z.strictObject({ paymentId: z.uuid() }),
  output: z.strictObject({
    approvalId: z.uuid().nullable(),
    amountMinor: z.int(),
    receivedOn: z.string(),
    balanceMinor: z.int(),
    snapshot: snapshotSchema.nullable(),
  }),
  permission: 'payments:notify',
  effect: 'read',
  async handler(ctx, { paymentId }) {
    const none = {
      approvalId: null,
      amountMinor: 0,
      receivedOn: '',
      balanceMinor: 0,
      snapshot: null,
    };
    const settings = await queries.invoicing.findInvoiceSettings(ctx.tx);
    const payment = await queries.payments.findPayment(ctx.tx, paymentId);
    const approvalId = settings?.receiptsApprovalId ?? null;
    if (approvalId === null || payment?.source !== 'stripe' || payment.receiptSentAt !== null) {
      return none;
    }
    const invoice = await queries.invoicing.findDocument(ctx.tx, payment.documentId);
    if (invoice?.status !== 'issued') return none;
    return {
      approvalId,
      amountMinor: payment.amountMinor,
      receivedOn: payment.receivedOn,
      balanceMinor: (await balanceOf(ctx.tx, ctx.studioId, invoice, ctx.now)).balanceMinor,
      snapshot: snapshotSchema.parse(invoice.snapshot),
    };
  },
});

export const paymentMarkReceipted = defineCommand({
  name: 'payment.mark-receipted',
  summary: 'Record that a payment’s receipt went out, under the standing approval that allowed it.',
  input: z.strictObject({ paymentId: z.uuid(), approvalId: z.uuid() }),
  output: z.strictObject({ recorded: z.boolean() }),
  permission: 'payments:notify',
  effect: 'write',
  async handler(ctx, { paymentId }) {
    ctx.entity('payment', paymentId);
    return { recorded: await queries.payments.markReceiptSent(ctx.tx, paymentId, ctx.now) };
  },
});
