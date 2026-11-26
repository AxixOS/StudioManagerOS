/**
 * What the site's route knows about a form beyond what was typed (ADR 0045):
 * when the form was drawn, and who sent it. Both are made here, on the server,
 * with keys of their own derived from the app's secret; neither can be made up
 * by a visitor, and the sender's network address never leaves this file.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const keyFor = (secret: string, purpose: string): Buffer =>
  createHmac('sha256', secret).update(`studio-forms:${purpose}`).digest();

const mac = (key: Buffer, text: string): string =>
  createHmac('sha256', key).update(text).digest('base64url');

/** The moment a form was drawn, signed: `<milliseconds>.<signature>`. */
export function signStamp(secret: string, now: Date): string {
  const moment = String(now.getTime());
  return `${moment}.${mac(keyFor(secret, 'stamp'), moment)}`;
}

/**
 * How long ago a form was drawn, in milliseconds, if its stamp is one this
 * server signed; `null` for a stamp that is missing, malformed or forged.
 */
export function readStamp(secret: string, stamp: string | null, now: Date): number | null {
  const match = /^(\d{1,15})\.([A-Za-z0-9_-]{43})$/.exec(stamp ?? '');
  if (match === null) return null;
  const [, moment = '', signature = ''] = match;
  const expected = Buffer.from(mac(keyFor(secret, 'stamp'), moment));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return now.getTime() - Number(moment);
}

/**
 * The sender of a request as a keyed hash of its network address and the day:
 * the same sender is the same value for a day, and nobody can turn it back into
 * an address. `undefined` when the request does not say where it came from.
 *
 * On the hosting platform the first address of `x-forwarded-for` is the
 * visitor's, set by the platform itself.
 */
export function senderOf(secret: string, headers: Headers, now: Date): string | undefined {
  const address =
    headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? headers.get('x-real-ip')?.trim();
  if (address === undefined || address === '') return undefined;
  const day = now.toISOString().slice(0, 10);
  return mac(keyFor(secret, 'sender'), `${day}|${address}`).slice(0, 32);
}
