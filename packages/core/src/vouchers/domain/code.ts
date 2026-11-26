/**
 * A voucher's code (ADR 0052). The jobs app makes it from the order with the
 * app's secret, so a retried email carries the same code; only its hash is
 * stored, with its last four characters to show the studio.
 *
 * Twelve characters from 32 that cannot be taken for each other (no 0, O, 1
 * or I), in groups of four: sixty bits, read aloud at the counter without
 * spelling. A typed code is brought into one spelling before it is looked up.
 *
 * Pure code.
 */
import { createHash, createHmac } from 'node:crypto';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LENGTH = 12;

/** The code of the voucher of `orderId`, as printed: `ABCD-EFGH-JKLM`. */
export function voucherCodeFor(secret: string, orderId: string): string {
  const bytes = createHmac('sha256', secret).update(`voucher-code:${orderId}`).digest();
  let bits = 0n;
  for (const byte of bytes.subarray(0, 8)) bits = (bits << 8n) | BigInt(byte);
  let code = '';
  for (let i = 0; i < LENGTH; i += 1) {
    code += CODE_ALPHABET[Number(bits & 31n)] ?? '';
    bits >>= 5n;
  }
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;
}

/** A code as somebody typed it, in the one spelling: upper case, letters and digits only. */
export const normalizeCode = (typed: string): string =>
  typed.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Whether a typed code could be one at all: anything else is not even looked up. */
export const looksLikeCode = (typed: string): boolean => {
  const code = normalizeCode(typed);
  // A voucher sold by the old system keeps the code its buyer holds (ADR 0062): its
  // spelling is the old system's, and it is found by its hash like any other.
  return (
    (code.length === LENGTH && new RegExp(`^[${CODE_ALPHABET}]+$`).test(code)) ||
    OLD_CODE.test(code)
  );
};

/** A code the old system printed, in the one spelling: letters and digits, six to thirty-two. */
const OLD_CODE = /^[A-Z0-9]{6,32}$/;

/** What is stored of a code. */
export const hashCode = (typed: string): string =>
  createHash('sha256')
    .update(`voucher-code:${normalizeCode(typed)}`)
    .digest('base64url');

/** The last four characters, shown to the studio beside a voucher. */
export const codeHint = (typed: string): string => normalizeCode(typed).slice(-4);

/**
 * The address of the page a buyer waits on, and comes back to from Stripe:
 * the checkout's id and a short signature with the app's secret, so the web
 * app and the jobs app make the same one and nobody can guess another.
 */
export const orderPageRef = (secret: string, checkoutId: string): string =>
  `${checkoutId}.${createHmac('sha256', secret).update(`voucher-page:${checkoutId}`).digest('base64url').slice(0, 22)}`;

/** The checkout a page address names, if this secret signed it. */
export function checkoutOfPageRef(secret: string, ref: string): string | undefined {
  const [checkoutId] = ref.split('.');
  if (checkoutId === undefined || !/^[0-9a-f-]{36}$/.test(checkoutId)) return undefined;
  return orderPageRef(secret, checkoutId) === ref ? checkoutId : undefined;
}

/** Where a buyer waits for and comes back to their voucher order, on the studio's site. */
export const VOUCHER_PAGE_PREFIX = '/_voucher/';
