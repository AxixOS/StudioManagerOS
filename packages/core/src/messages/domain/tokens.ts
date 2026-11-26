/**
 * The tokens of studio email (ADR 0059), made by the jobs app with the app's
 * secret so a retried email carries the same one; only their hashes are
 * kept. A reply token names a studio and a client, and stands in the address
 * a client replies to; an unsubscribe token names one send.
 *
 * And the signature of the inbound provider's webhook, checked the way Resend
 * signs it (Svix): an HMAC-SHA256 of the message id, the timestamp and the raw
 * body, with the secret that follows `whsec_`, within five minutes.
 *
 * Pure code.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** What a token looks like: 26 lower-case letters and digits; anything else is not looked up. */
export const MAIL_TOKEN = /^[a-z0-9]{26}$/;

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
function base32(bytes: Buffer, length: number): string {
  let bits = 0n;
  for (const byte of bytes) bits = (bits << 8n) | BigInt(byte);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ALPHABET[Number(bits & 31n)] ?? '';
    bits >>= 5n;
  }
  return out;
}

const tokenFor = (secret: string, purpose: string): string =>
  base32(createHmac('sha256', secret).update(purpose).digest().subarray(0, 17), 26);

/** The token in the reply address of everything a studio sends a client. */
export const replyTokenFor = (secret: string, studioId: string, clientId: string): string =>
  tokenFor(secret, `mail-reply:${studioId}:${clientId}`);

/** The token in the unsubscribe link of one marketing send. */
export const unsubscribeTokenFor = (secret: string, sendId: string): string =>
  tokenFor(secret, `mail-unsubscribe:${sendId}`);

/** What is kept of a token. */
export const hashMailToken = (token: string): string =>
  createHash('sha256').update(`mail-token:${token}`).digest('base64url');

/** The address a client replies to: `reply+<token>@<inbound domain>`. */
export const replyAddress = (token: string, inboundDomain: string): string =>
  `reply+${token}@${inboundDomain}`;

/**
 * What an address an email was sent to says, at the inbound domain: a reply
 * token, a studio's own address (`<slug>@`), or nothing of ours.
 */
export function readInboundAddress(
  address: string,
  inboundDomain: string,
): { kind: 'reply'; token: string } | { kind: 'studio'; slug: string } | null {
  const bare = /<([^>]+)>/.exec(address)?.[1] ?? address;
  const at = bare.trim().toLowerCase().lastIndexOf('@');
  if (at < 1) return null;
  const local = bare.trim().toLowerCase().slice(0, at);
  const domain = bare
    .trim()
    .toLowerCase()
    .slice(at + 1);
  if (domain !== inboundDomain.toLowerCase()) return null;
  const reply = /^reply\+([a-z0-9]{26})$/.exec(local)?.[1];
  if (reply !== undefined) return { kind: 'reply', token: reply };
  if (/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(local)) return { kind: 'studio', slug: local };
  return null;
}

const TOLERANCE_SECONDS = 5 * 60;

/** Whether an inbound webhook was signed with the secret, within five minutes of `now`. */
export function verifyInboundSignature(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  rawBody: string,
  now: Date,
): boolean {
  const { id, timestamp, signature } = headers;
  if (id === null || timestamp === null || signature === null) return false;
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest();
  return signature.split(' ').some((part) => {
    const [version, value] = part.split(',');
    if (version !== 'v1' || value === undefined) return false;
    const given = Buffer.from(value, 'base64');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Signs an inbound webhook as the provider does: for the stand-in and the tests. */
export function signInbound(
  secret: string,
  id: string,
  timestamp: number,
  rawBody: string,
): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const value = createHmac('sha256', key)
    .update(`${id}.${String(timestamp)}.${rawBody}`)
    .digest('base64');
  return `v1,${value}`;
}
