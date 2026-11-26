/**
 * What the jobs app records and asks about a voucher (ADR 0052). Once its
 * order is paid it issues the voucher with the hash of the code it made, loads
 * what the PDF and the email say, and records each email sent, once.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { localDate } from '../../site/domain/document.ts';
import { validUntil } from '../domain/price.ts';

export const voucherIssue = defineCommand({
  name: 'voucher.issue',
  summary:
    'Issue the voucher of a paid order with the hash of its code. Once: a second call finds the first.',
  input: z.strictObject({
    orderId: z.uuid(),
    codeHash: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    codeHint: z.string().regex(/^[A-Z0-9]{4}$/),
  }),
  output: z.strictObject({ voucherId: z.uuid() }),
  permission: 'vouchers:issue',
  effect: 'write',
  // The hash of a code that is money: the audit log keeps the order.
  redact: (input) => ({ orderId: input.orderId }),
  async handler(ctx, input) {
    const order = await queries.vouchers.findOrder(ctx.tx, input.orderId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (order?.status !== 'paid' || studio === undefined) {
      throw new CommandError('not_found', 'voucher_order');
    }
    const day = localDate(order.paidAt ?? ctx.now, studio.timeZone);
    const voucher = await queries.vouchers.issueVoucher(ctx.tx, {
      studioId: ctx.studioId,
      orderId: order.id,
      kind: order.kind,
      codeHash: input.codeHash,
      codeHint: input.codeHint,
      valueMinor: order.valueMinor,
      currency: order.currency,
      validUntil: validUntil(day, order.validityMonths),
    });
    ctx.entity('voucher', voucher.id);
    return { voucherId: voucher.id };
  },
});

export const voucherLetter = defineCommand({
  name: 'voucher.letter',
  summary: 'Load what a voucher’s PDF and its emails say, and which of them went out already.',
  input: z.strictObject({ orderId: z.uuid() }),
  output: z.strictObject({
    voucherId: z.uuid(),
    kind: z.enum(['session', 'value']),
    productName: z.string(),
    valueMinor: z.int(),
    currency: z.string(),
    validUntil: z.string().nullable(),
    voided: z.boolean(),
    buyer: z.strictObject({ name: z.string(), email: z.string() }),
    recipient: z.strictObject({ name: z.string().nullable(), email: z.string().nullable() }),
    message: z.string().nullable(),
    sendOn: z.string().nullable(),
    locale: z.enum(['de', 'en']),
    studioName: z.string(),
    studioHost: z.string().nullable(),
    sentAt: z.iso.datetime().nullable(),
    giftSentAt: z.iso.datetime().nullable(),
  }),
  permission: 'vouchers:issue',
  effect: 'read',
  async handler(ctx, { orderId }) {
    const order = await queries.vouchers.findOrder(ctx.tx, orderId);
    const voucher = await queries.vouchers.voucherOfOrder(ctx.tx, orderId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (order === undefined || voucher === undefined || studio === undefined) {
      throw new CommandError('not_found', 'voucher');
    }
    return {
      voucherId: voucher.id,
      kind: voucher.kind,
      productName: order.productName,
      valueMinor: voucher.valueMinor,
      currency: voucher.currency,
      validUntil: voucher.validUntil,
      voided: voucher.voidedAt !== null,
      buyer: { name: order.buyerName, email: order.buyerEmail },
      recipient: { name: order.recipientName, email: order.recipientEmail },
      message: order.message,
      sendOn: order.sendOn,
      locale: order.locale === 'de' ? ('de' as const) : ('en' as const),
      studioName: studio.name,
      studioHost: (await queries.site.findPrimaryHost(ctx.tx)) ?? null,
      sentAt: voucher.sentAt?.toISOString() ?? null,
      giftSentAt: voucher.giftSentAt?.toISOString() ?? null,
    };
  },
});

export const voucherMarkSent = defineCommand({
  name: 'voucher.mark-sent',
  summary:
    'Record that a voucher’s email went out, to its buyer or, for a gift, its recipient. Once.',
  input: z.strictObject({ voucherId: z.uuid(), to: z.enum(['buyer', 'recipient']) }),
  output: z.strictObject({ recorded: z.boolean() }),
  permission: 'vouchers:issue',
  effect: 'write',
  async handler(ctx, { voucherId, to }) {
    ctx.entity('voucher', voucherId);
    return { recorded: await queries.vouchers.markVoucherSent(ctx.tx, voucherId, to, ctx.now) };
  },
});
