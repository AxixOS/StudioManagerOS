import { readEvent, verifySignature } from '@studio/core/payments';
import type { Container } from '../../container.ts';
import { keep } from './events.ts';

/**
 * The one Connect webhook for every studio (ADRs 0009, 0051). It checks the
 * signature over the raw body, reads the few facts that matter through a
 * schema, finds the studio of the account the event happened on, and keeps
 * the facts once. A job acts on them; the answer goes back at once.
 *
 * An event nobody here acts on, or one for an account nobody here has, is
 * answered 200 and dropped, or Stripe would send it again for days. A bad
 * signature is a 400 and nothing is read. Only a failure here is a 500, so
 * Stripe tries again.
 */
type Deps = Pick<Container, 'kernel' | 'db' | 'stripe'>;

/** Larger than any event Stripe sends about a session or a refund. */
const MAX_BODY_BYTES = 512 * 1024;

export interface WebhookAnswer {
  status: 200 | 400 | 413 | 503;
  body: { received: boolean; kept?: boolean; reason?: string };
}

export async function receiveStripeEvent(
  c: Deps,
  body: string,
  signature: string | undefined,
  now: Date = new Date(),
): Promise<WebhookAnswer> {
  if (c.stripe === null) return { status: 503, body: { received: false, reason: 'not_set_up' } };
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
    return { status: 413, body: { received: false, reason: 'too_large' } };
  }
  const verdict = verifySignature(c.stripe.webhookSecret, signature, body, now);
  if (verdict !== 'valid') return { status: 400, body: { received: false, reason: verdict } };
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { status: 400, body: { received: false, reason: 'unreadable' } };
  }
  const read = readEvent(parsed);
  if ('dropped' in read)
    return { status: 200, body: { received: true, kept: false, reason: read.dropped } };
  const studioId = await c.db.studioForStripeAccount(read.kept.accountId);
  if (studioId === undefined) {
    return { status: 200, body: { received: true, kept: false, reason: 'unknown_account' } };
  }
  const kept = await keep(c, studioId, read.kept);
  return { status: 200, body: { received: true, kept: kept !== undefined } };
}
