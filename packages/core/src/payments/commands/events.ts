/**
 * The one Stripe webhook's two steps (ADRs 0009, 0051). The jobs app checks the
 * signature and finds the studio of the account; `stripe.record-event` keeps
 * the facts once, and a job hands them to `stripe.process-event`. The
 * reconciliation and the answer to a refund call go through the same two
 * steps, each with an id of its own, so everything Stripe said is in one log.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { stripeFacts } from '../domain/events.ts';
import { OUTCOMES, settleCheckout, settleRefund } from './settle.ts';

export const stripeRecordEvent = defineCommand({
  name: 'stripe.record-event',
  summary:
    'Keep what an event from Stripe said, once: a second delivery of the same event is recognised and changes nothing.',
  input: z.strictObject({
    accountId: z.string().regex(/^acct_[A-Za-z0-9_-]{1,200}$/),
    /** `evt_…` from the webhook; `reconcile:…` or `refund:…` for what was read from Stripe itself. */
    eventId: z
      .string()
      .regex(/^(evt_[A-Za-z0-9_-]{1,200}|(reconcile|refund):[A-Za-z0-9_:-]{1,300})$/),
    type: z.string().min(1).max(100),
    facts: stripeFacts,
  }),
  output: z.strictObject({ kept: z.boolean(), id: z.uuid().nullable() }),
  permission: 'payments:record',
  effect: 'write',
  category: 'webhooks',
  redact: (input) => ({ eventId: input.eventId, type: input.type }),
  async handler(ctx, input) {
    const account = await queries.payments.findStripeAccount(ctx.tx);
    if (account?.accountId !== input.accountId)
      throw new CommandError('not_found', 'stripe_account');
    const event = await queries.payments.insertStripeEvent(ctx.tx, {
      studioId: ctx.studioId,
      accountId: input.accountId,
      eventId: input.eventId,
      type: input.type,
      facts: input.facts,
    });
    if (event === undefined) return { kept: false, id: null };
    ctx.entity('stripe-event', event.id);
    await ctx.emit('stripe/event.received', { studioId: ctx.studioId, eventId: event.id });
    return { kept: true, id: event.id };
  },
});

export const stripeProcessEvent = defineCommand({
  name: 'stripe.process-event',
  summary:
    'Act on a kept event from Stripe: record a payment, close a checkout, or settle a refund. Once; a second run says what the first did.',
  input: z.strictObject({ eventId: z.uuid() }),
  output: z.strictObject({ outcome: z.enum(OUTCOMES), repeated: z.boolean() }),
  permission: 'payments:record',
  effect: 'write',
  category: 'webhooks',
  async handler(ctx, { eventId }) {
    const event = await queries.payments.findStripeEvent(ctx.tx, eventId);
    if (event === undefined) throw new CommandError('not_found', 'stripe_event');
    if (event.processedAt !== null) {
      const before = z.enum(OUTCOMES).safeParse(event.outcome);
      return { outcome: before.success ? before.data : 'nothing_to_do', repeated: true };
    }
    const facts = stripeFacts.parse(event.facts);
    const outcome =
      facts.kind === 'checkout'
        ? await settleCheckout(ctx, facts, event.type)
        : await settleRefund(ctx, facts);
    await queries.payments.markEventProcessed(ctx.tx, event.id, outcome, ctx.now);
    ctx.entity('stripe-event', event.id);
    return { outcome, repeated: false };
  },
});
