import { randomBytes } from 'node:crypto';

/**
 * A UUID version 7 (RFC 9562): 48 bits of time, then random bits. Ids made
 * later sort later, which keeps indexes compact. Postgres makes its own with
 * `uuidv7()`; this is for the rare id the application must know before it inserts.
 */
export function uuidv7(now: Date = new Date()): string {
  const bytes = randomBytes(16);
  const time = BigInt(now.getTime());
  for (let index = 0; index < 6; index++) {
    bytes[index] = Number((time >> BigInt(8 * (5 - index))) & 0xffn);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70; // version 7
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // RFC variant
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

/**
 * 32 random hexadecimal characters: a name for something the public may be
 * shown, which says nothing about what it belongs to and cannot be guessed.
 */
export function publicToken(): string {
  return randomBytes(16).toString('hex');
}
