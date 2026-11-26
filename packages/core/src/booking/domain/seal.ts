/**
 * Sealing what a studio's calendar connection holds (ADR 0048): the one-time
 * code Google sends back and the refresh token it is exchanged for. AES-256-GCM
 * with a key of its own, derived from the app's secret for this purpose only;
 * the database holds nothing that opens a calendar.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/** A key of its own per purpose: what one purpose sealed, another cannot open. */
const keyOf = (secret: string, purpose = 'studio-calendar'): Buffer =>
  createHmac('sha256', secret).update(`${purpose}:seal`).digest();

/** `v1.<iv>.<tag>.<ciphertext>`, each base64url. */
export function seal(secret: string, plain: string, purpose?: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyOf(secret, purpose), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv, tag, body]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join('.');
}

/** What was sealed, or `undefined` for anything this secret did not seal. */
export function unseal(secret: string, sealed: string, purpose?: string): string | undefined {
  const [version, iv, tag, body] = sealed.split('.');
  if (version !== 'v1' || iv === undefined || tag === undefined || body === undefined)
    return undefined;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      keyOf(secret, purpose),
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(body, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return undefined;
  }
}

/** The `state` of a connection: who asked, for which studio, until when; signed. */
export function signState(
  secret: string,
  state: { studioId: string; userId: string; until: number },
): string {
  const body = Buffer.from(JSON.stringify(state)).toString('base64url');
  const mac = createHmac('sha256', keyOf(secret)).update(`state:${body}`).digest('base64url');
  return `${body}.${mac}`;
}

/** The state again, if this server signed it and it has not ended. */
export function readState(
  secret: string,
  value: string | null,
  now: Date,
): { studioId: string; userId: string } | undefined {
  const [body, mac] = (value ?? '').split('.');
  if (body === undefined || mac === undefined) return undefined;
  const expected = createHmac('sha256', keyOf(secret)).update(`state:${body}`).digest('base64url');
  if (expected.length !== mac.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(mac)))
    return undefined;
  try {
    const state = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      studioId?: unknown;
      userId?: unknown;
      until?: unknown;
    };
    if (
      typeof state.studioId !== 'string' ||
      typeof state.userId !== 'string' ||
      typeof state.until !== 'number'
    ) {
      return undefined;
    }
    return state.until > now.getTime()
      ? { studioId: state.studioId, userId: state.userId }
      : undefined;
  } catch {
    return undefined;
  }
}
