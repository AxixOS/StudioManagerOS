/**
 * What is kept of an event from Stripe (ADRs 0009, 0051): the few facts that
 * decide what happens here, read through a schema. The rest of the object,
 * the client's name, address and card details among it, is never stored.
 *
 * An event of a type nobody here acts on, or one that does not fit, is
 * answered and dropped: Stripe would otherwise send it again for days.
 *
 * Pure code.
 */
import { z } from 'zod';

const id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[A-Za-z0-9_-]{1,200}$`));
const uuid = z.uuid();

/**
 * The metadata a Checkout Session is made with here, and nothing else is trusted from it:
 * the studio, the checkout, and the invoice, the voucher order (ADR 0052) or the print order
 * (ADR 0055) it pays: exactly one of the three.
 */
export const checkoutMetadata = z
  .object({
    studio_id: uuid,
    checkout_id: uuid,
    document_id: uuid.optional(),
    voucher_order_id: uuid.optional(),
    print_order_id: uuid.optional(),
  })
  .refine(
    (m) =>
      [m.document_id, m.voucher_order_id, m.print_order_id].filter((id) => id !== undefined)
        .length === 1,
  );

export const checkoutFacts = z.strictObject({
  kind: z.literal('checkout'),
  sessionId: id('cs'),
  status: z.enum(['open', 'complete', 'expired']),
  paymentStatus: z.enum(['paid', 'unpaid', 'no_payment_required']),
  /** What the session captured, in minor units. */
  amountTotal: z.int().min(0),
  currency: z.string().regex(/^[A-Z]{3}$/),
  paymentIntentId: id('pi').nullable(),
  studioId: uuid,
  /** The invoice it pays, or the voucher order: one of the two. */
  documentId: uuid.nullable(),
  voucherOrderId: uuid.nullable(),
  printOrderId: uuid.nullable(),
  checkoutId: uuid,
});
export type CheckoutFacts = z.infer<typeof checkoutFacts>;

export const refundFacts = z.strictObject({
  kind: z.literal('refund'),
  refundId: id('re'),
  status: z.enum(['pending', 'requires_action', 'succeeded', 'failed', 'canceled']),
  amount: z.int().min(0),
  currency: z.string().regex(/^[A-Z]{3}$/),
  paymentIntentId: id('pi').nullable(),
  /** The refund here it answers, from the metadata it was asked with. */
  refundRowId: uuid.nullable(),
});
export type RefundFacts = z.infer<typeof refundFacts>;

export const stripeFacts = z.discriminatedUnion('kind', [checkoutFacts, refundFacts]);
export type StripeFacts = z.infer<typeof stripeFacts>;

export const CHECKOUT_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
] as const;
export const REFUND_EVENTS = ['refund.created', 'refund.updated', 'refund.failed'] as const;

const sessionObject = z.object({
  id: z.string(),
  object: z.literal('checkout.session'),
  status: z.string(),
  payment_status: z.string(),
  amount_total: z.int().nullable(),
  currency: z.string().nullable(),
  payment_intent: z.union([z.string(), z.object({ id: z.string() })]).nullable(),
  metadata: z.record(z.string(), z.string()).nullable(),
});

const refundObject = z.object({
  id: z.string(),
  object: z.literal('refund'),
  status: z.string(),
  amount: z.int(),
  currency: z.string(),
  payment_intent: z.union([z.string(), z.object({ id: z.string() })]).nullable(),
  metadata: z.record(z.string(), z.string()).nullable().optional(),
});

const eventEnvelope = z.object({
  id: z.string().regex(/^evt_[A-Za-z0-9_-]{1,200}$/),
  type: z.string().max(100),
  /** The connected account it happened on: absent for the platform's own events. */
  account: z
    .string()
    .regex(/^acct_[A-Za-z0-9_-]{1,200}$/)
    .optional(),
  data: z.object({ object: z.unknown() }),
});

const intentId = (value: string | { id: string } | null): string | null =>
  value === null ? null : typeof value === 'string' ? value : value.id;

/** The facts of a Checkout Session, as an event or the API hands it. `undefined`: not one of ours. */
export function sessionFacts(object: unknown): CheckoutFacts | undefined {
  const session = sessionObject.safeParse(object);
  if (!session.success) return undefined;
  const s = session.data;
  const metadata = checkoutMetadata.safeParse(s.metadata ?? {});
  if (!metadata.success) return undefined;
  const facts = checkoutFacts.safeParse({
    kind: 'checkout',
    sessionId: s.id,
    status: s.status,
    paymentStatus: s.payment_status,
    amountTotal: s.amount_total ?? 0,
    currency: (s.currency ?? '').toUpperCase(),
    paymentIntentId: intentId(s.payment_intent),
    studioId: metadata.data.studio_id,
    documentId: metadata.data.document_id ?? null,
    voucherOrderId: metadata.data.voucher_order_id ?? null,
    printOrderId: metadata.data.print_order_id ?? null,
    checkoutId: metadata.data.checkout_id,
  });
  return facts.success ? facts.data : undefined;
}

export function refundFactsOf(object: unknown): RefundFacts | undefined {
  const refund = refundObject.safeParse(object);
  if (!refund.success) return undefined;
  const facts = refundFacts.safeParse({
    kind: 'refund',
    refundId: refund.data.id,
    status: refund.data.status,
    amount: refund.data.amount,
    currency: refund.data.currency.toUpperCase(),
    paymentIntentId: intentId(refund.data.payment_intent),
    refundRowId: uuid.safeParse(refund.data.metadata?.refund_id).data ?? null,
  });
  return facts.success ? facts.data : undefined;
}

export interface ReadEvent {
  eventId: string;
  accountId: string;
  type: string;
  facts: StripeFacts;
}

/** An event body as Stripe posts it: what to keep, or why nothing is. */
export function readEvent(
  body: unknown,
): { kept: ReadEvent } | { dropped: 'unreadable' | 'no_account' | 'not_handled' } {
  const envelope = eventEnvelope.safeParse(body);
  if (!envelope.success) return { dropped: 'unreadable' };
  const { id: eventId, type, account, data } = envelope.data;
  if (account === undefined) return { dropped: 'no_account' };
  const facts = (CHECKOUT_EVENTS as readonly string[]).includes(type)
    ? sessionFacts(data.object)
    : (REFUND_EVENTS as readonly string[]).includes(type)
      ? refundFactsOf(data.object)
      : undefined;
  if (facts === undefined) return { dropped: 'not_handled' };
  return { kept: { eventId, accountId: account, type, facts } };
}
