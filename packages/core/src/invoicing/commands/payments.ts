/**
 * Money received against an invoice, recorded by a person (ADR 0008): a bank
 * transfer, cash. The ledger is the truth; the invoice's state is read from it.
 * A payment recorded by mistake is reversed, and stays visible as reversed.
 * Payments through Stripe join the same ledger in Phase 10.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';

export const paymentRecord = defineCommand({
  name: 'payment.record',
  summary: 'Record money received against an issued invoice: how much, how, and on which day.',
  input: z.strictObject({
    documentId: z.uuid(),
    amountMinor: z.int().min(1, 'too_small').max(1_000_000_000, 'too_big'),
    method: z.string().trim().min(1, 'method_missing').max(60, 'too_long'),
    reference: z
      .string()
      .trim()
      .max(140, 'too_long')
      .transform((value) => (value === '' ? null : value))
      .nullable(),
    receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date_invalid'),
  }),
  output: z.strictObject({ id: z.uuid() }),
  permission: 'invoicing:edit',
  effect: 'write',
  // Money and a reference: the audit keeps that it happened and how much.
  redact: (input) => ({ documentId: input.documentId, amountMinor: input.amountMinor }),
  // The assistant may prepare a payment somebody told it of; a person records it (ADR 0056).
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  async preview(ctx, input) {
    const invoice = await queries.invoicing.findDocument(ctx.tx, input.documentId);
    if (invoice === undefined || invoice.kind !== 'invoice' || invoice.status !== 'issued') {
      throw new CommandError('not_found', 'invoice');
    }
    const number = (invoice.snapshot as { number?: string | null } | null)?.number ?? '';
    return {
      facts: [
        { key: 'invoice', value: number },
        { key: 'amount', value: `${String(input.amountMinor)} ${invoice.currency}` },
        { key: 'method', value: input.method },
        { key: 'receivedOn', value: input.receivedOn },
      ],
    };
  },
  async handler(ctx, input) {
    const invoice = await queries.invoicing.findDocument(ctx.tx, input.documentId);
    if (invoice === undefined || invoice.kind !== 'invoice' || invoice.status !== 'issued') {
      throw new CommandError('not_found', 'invoice');
    }
    const payment = await queries.invoicing.insertPayment(ctx.tx, {
      studioId: ctx.studioId,
      documentId: invoice.id,
      amountMinor: input.amountMinor,
      currency: invoice.currency,
      source: 'manual',
      method: input.method,
      reference: input.reference,
      receivedOn: input.receivedOn,
      recordedBy: actorId(ctx.actor),
    });
    ctx.entity('payment', payment.id);
    return { id: payment.id };
  },
});

export const paymentReverse = defineCommand({
  name: 'payment.reverse',
  summary: 'Reverse a payment recorded by mistake. It stays in the list, marked as reversed.',
  input: z.strictObject({ paymentId: z.uuid() }),
  output: z.strictObject({ reversed: z.literal(true) }),
  permission: 'invoicing:edit',
  effect: 'write',
  async handler(ctx, input) {
    if (!(await queries.invoicing.reversePayment(ctx.tx, input.paymentId, ctx.now))) {
      throw new CommandError('not_found', 'payment');
    }
    ctx.entity('payment', input.paymentId);
    return { reversed: true as const };
  },
});
