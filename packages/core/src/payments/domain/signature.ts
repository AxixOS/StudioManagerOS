/**
 * Stripe's webhook signature (ADR 0051): the header `Stripe-Signature` holds a
 * timestamp `t` and one or more `v1` signatures, each an HMAC-SHA256 with the
 * endpoint's secret over `<t>.<the raw body>`. An event older than the
 * tolerance is refused, so a recorded one cannot be played back later.
 *
 * The jobs app checks with this; the stand-in for Stripe signs with it, so
 * both speak exactly the same scheme.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_TOLERANCE_SECONDS = 300;

const mac = (secret: string, timestamp: number, payload: string): string =>
  createHmac('sha256', secret)
    .update(`${String(timestamp)}.${payload}`, 'utf8')
    .digest('hex');

/** The header Stripe sends with `payload`, signed at `timestamp` (seconds). */
export function signatureHeader(secret: string, payload: string, timestamp: number): string {
  return `t=${String(timestamp)},v1=${mac(secret, timestamp, payload)}`;
}

export type SignatureVerdict = 'valid' | 'missing' | 'malformed' | 'too_old' | 'mismatch';

export function verifySignature(
  secret: string,
  header: string | undefined,
  payload: string,
  now: Date,
  toleranceSeconds: number = SIGNATURE_TOLERANCE_SECONDS,
): SignatureVerdict {
  if (header === undefined || header.trim() === '') return 'missing';
  let timestamp: number | undefined;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, value] = part.trim().split('=', 2);
    if (key === 't' && value !== undefined && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (key === 'v1' && value !== undefined && /^[a-f0-9]{64}$/.test(value)) signatures.push(value);
  }
  if (timestamp === undefined || signatures.length === 0) return 'malformed';
  if (Math.abs(now.getTime() / 1000 - timestamp) > toleranceSeconds) return 'too_old';
  const expected = Buffer.from(mac(secret, timestamp, payload), 'hex');
  const matches = signatures.some((signature) =>
    timingSafeEqual(Buffer.from(signature, 'hex'), expected),
  );
  return matches ? 'valid' : 'mismatch';
}
