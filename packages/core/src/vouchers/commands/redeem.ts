/**
 * Spending and giving back vouchers (ADR 0052). A person at the studio types
 * the code a client brings against an issued invoice: a value voucher pays
 * what is left of the invoice up to its balance; a session voucher pays once
 * and is spent. It is a payment of the invoice (`source: voucher`), so the
 * ledger, reminders and receipts read it as any other. The voucher's row is
 * locked meanwhile, so it is never spent twice.
 *
 * An unused voucher can be given back within 14 days of its sale, the
 * statutory withdrawal period for an online sale: a `charge` a person approves.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { balanceOf, todayFor } from '../../payments/commands/ledger.ts';
import { hashCode, looksLikeCode } from '../domain/code.ts';

const WITHDRAWAL_DAYS = 14;
const code = z.string().trim().min(1, 'code_missing').max(40, 'code_invalid');

const STATES = ['usable', 'spent', 'voided', 'expired'] as const;

async function stateOf(tx: StudioTx, voucher: queries.vouchers.Voucher, today: string) {
  const spentMinor = await queries.vouchers.spentOf(tx, voucher.id);
  const leftMinor = Math.max(0, voucher.valueMinor - spentMinor);
  const state: (typeof STATES)[number] =
    voucher.voidedAt !== null
      ? 'voided'
      : voucher.validUntil !== null && voucher.validUntil < today
        ? 'expired'
        : (voucher.kind === 'session' ? spentMinor > 0 : leftMinor === 0)
          ? 'spent'
          : 'usable';
  return { spentMinor, leftMinor, state };
}

async function voucherOfCode(tx: StudioTx, typed: string) {
  if (!looksLikeCode(typed)) {
    throw new CommandError('invalid_input', 'code_invalid', [
      { path: 'code', code: 'code_invalid' },
    ]);
  }
  const voucher = await queries.vouchers.lockVoucherByCode(tx, hashCode(typed));
  if (voucher === undefined) {
    throw new CommandError('invalid_input', 'code_unknown', [
      { path: 'code', code: 'code_unknown' },
    ]);
  }
  return voucher;
}

export const voucherFind = defineCommand({
  name: 'voucher.find',
  summary: 'Look a voucher up by the code a client brings: what it is, and what is left of it.',
  input: z.strictObject({ code }),
  output: z.strictObject({
    kind: z.enum(['session', 'value']),
    productName: z.string(),
    codeHint: z.string(),
    valueMinor: z.int(),
    leftMinor: z.int(),
    currency: z.string(),
    validUntil: z.string().nullable(),
    state: z.enum(STATES),
  }),
  permission: 'vouchers:redeem',
  effect: 'read',
  // A code is money: the audit log keeps that one was looked up.
  redact: () => ({}),
  async handler(ctx, input) {
    const voucher = await voucherOfCode(ctx.tx, input.code);
    const order = await queries.vouchers.findOrder(ctx.tx, voucher.orderId);
    const { leftMinor, state } = await stateOf(
      ctx.tx,
      voucher,
      await todayFor(ctx.tx, ctx.studioId, ctx.now),
    );
    return {
      kind: voucher.kind,
      productName: order?.productName ?? '',
      codeHint: voucher.codeHint,
      valueMinor: voucher.valueMinor,
      leftMinor,
      currency: voucher.currency,
      validUntil: voucher.validUntil,
      state,
    };
  },
});

export const voucherRedeem = defineCommand({
  name: 'voucher.redeem',
  summary:
    'Spend a voucher a client brings against an issued invoice: a value voucher up to its balance, a session voucher once.',
  input: z.strictObject({ code, documentId: z.uuid() }),
  output: z.strictObject({ paymentId: z.uuid(), amountMinor: z.int(), leftMinor: z.int() }),
  permission: 'vouchers:redeem',
  effect: 'write',
  redact: (input) => ({ documentId: input.documentId }),
  async handler(ctx, input) {
    const voucher = await voucherOfCode(ctx.tx, input.code);
    const invoice = await queries.payments.lockDocument(ctx.tx, input.documentId);
    if (invoice?.kind !== 'invoice' || invoice.status !== 'issued') {
      throw new CommandError('not_found', 'invoice');
    }
    const today = await todayFor(ctx.tx, ctx.studioId, ctx.now);
    const { leftMinor, state } = await stateOf(ctx.tx, voucher, today);
    if (state !== 'usable') {
      throw new CommandError('conflict', `voucher_${state}`, [
        { path: 'code', code: `voucher_${state}` },
      ]);
    }
    if (voucher.currency !== invoice.currency) {
      throw new CommandError('invalid_input', 'voucher_currency', [
        { path: 'code', code: 'voucher_currency' },
      ]);
    }
    const owed = (await balanceOf(ctx.tx, ctx.studioId, invoice, ctx.now)).balanceMinor;
    const amountMinor = Math.min(leftMinor, owed);
    if (amountMinor <= 0) throw new CommandError('conflict', 'nothing_to_pay');
    const payment = await queries.invoicing.insertPayment(ctx.tx, {
      studioId: ctx.studioId,
      documentId: invoice.id,
      amountMinor,
      currency: invoice.currency,
      source: 'voucher',
      voucherId: voucher.id,
      method: 'voucher',
      reference: voucher.codeHint,
      receivedOn: today,
      recordedBy: actorId(ctx.actor),
    });
    ctx.entity('voucher', voucher.id);
    ctx.entity('payment', payment.id);
    // A session voucher is spent by its one use, whatever it covered.
    return {
      paymentId: payment.id,
      amountMinor,
      leftMinor: voucher.kind === 'session' ? 0 : leftMinor - amountMinor,
    };
  },
});

export const voucherList = defineCommand({
  name: 'voucher.list',
  summary: 'List the vouchers sold, newest first: what each is worth, what is left, and to whom.',
  input: z.strictObject({}),
  output: z.strictObject({
    vouchers: z.array(
      z.strictObject({
        id: z.uuid(),
        kind: z.enum(['session', 'value']),
        productName: z.string(),
        codeHint: z.string(),
        valueMinor: z.int(),
        leftMinor: z.int(),
        priceMinor: z.int(),
        currency: z.string(),
        buyerName: z.string(),
        recipientName: z.string().nullable(),
        validUntil: z.string().nullable(),
        state: z.enum(STATES),
        issuedAt: z.iso.datetime(),
        /** Whether it may still be given back: unused, within 14 days of its sale. */
        refundable: z.boolean(),
      }),
    ),
  }),
  permission: 'vouchers:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const today = await todayFor(ctx.tx, ctx.studioId, ctx.now);
    const rows = await queries.vouchers.voucherRows(ctx.tx);
    return {
      vouchers: await Promise.all(
        rows.map(async ({ voucher, order }) => {
          const { leftMinor, state, spentMinor } = await stateOf(ctx.tx, voucher, today);
          return {
            id: voucher.id,
            kind: voucher.kind,
            productName: order.productName,
            codeHint: voucher.codeHint,
            valueMinor: voucher.valueMinor,
            leftMinor,
            priceMinor: order.priceMinor,
            currency: voucher.currency,
            buyerName: order.buyerName,
            recipientName: order.recipientName,
            validUntil: voucher.validUntil,
            state,
            issuedAt: voucher.issuedAt.toISOString(),
            refundable:
              state === 'usable' &&
              spentMinor === 0 &&
              order.status === 'paid' &&
              ctx.now.getTime() - (order.paidAt?.getTime() ?? 0) <= WITHDRAWAL_DAYS * 86_400_000,
          };
        }),
      ),
    };
  },
});

export const voucherRefund = defineCommand({
  name: 'voucher.refund',
  summary:
    'Give a buyer their money back for an unused voucher, within 14 days of its sale: through Stripe, and the voucher is void.',
  input: z.strictObject({ voucherId: z.uuid() }),
  output: z.strictObject({ refundId: z.uuid() }),
  permission: 'payments:refund',
  effect: 'charge',
  async preview(ctx, { voucherId }) {
    const { order, voucher } = await refundable(ctx.tx, voucherId, ctx.now);
    return {
      facts: [
        { key: 'voucher', value: voucher.codeHint },
        { key: 'refund', value: `${String(order.priceMinor)} ${order.currency}` },
      ],
    };
  },
  async handler(ctx, { voucherId }) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    const { order } = await refundable(ctx.tx, voucherId, ctx.now);
    const refund = await queries.payments.insertRefund(ctx.tx, {
      studioId: ctx.studioId,
      voucherOrderId: order.id,
      amountMinor: order.priceMinor,
      currency: order.currency,
      approvalId: ctx.approvalId,
      requestedBy: actorId(ctx.actor),
    });
    ctx.entity('refund', refund.id);
    await ctx.emit('payment/refund.approved', { studioId: ctx.studioId, refundId: refund.id });
    return { refundId: refund.id };
  },
});

async function refundable(tx: StudioTx, voucherId: string, now: Date) {
  const voucher = await queries.vouchers.findVoucher(tx, voucherId);
  const order =
    voucher === undefined ? undefined : await queries.vouchers.lockOrder(tx, voucher.orderId);
  if (voucher === undefined || order === undefined) throw new CommandError('not_found', 'voucher');
  const spent = await queries.vouchers.spentOf(tx, voucher.id);
  const refunding = await queries.payments.liveRefundsOfVoucherOrder(tx, order.id);
  if (voucher.voidedAt !== null || order.status !== 'paid' || spent > 0 || refunding > 0) {
    throw new CommandError('conflict', 'voucher_used');
  }
  if (now.getTime() - (order.paidAt?.getTime() ?? 0) > WITHDRAWAL_DAYS * 86_400_000) {
    throw new CommandError('conflict', 'withdrawal_period_over');
  }
  return { voucher, order };
}
