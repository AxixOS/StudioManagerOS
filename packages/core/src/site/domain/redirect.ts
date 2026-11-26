/**
 * Addresses that lead somewhere else on the same site (ADR 0038): a page that
 * moved, or an address of the website a studio had before.
 *
 * An address somebody asks for is brought into one spelling before it is looked
 * up, and a redirect is kept in that same spelling. So `/Galerie/`, `/galerie`
 * and `/galerie/?seite=2` are one address, and nobody has to list all three.
 * Pure rules only.
 */
import { z } from 'zod';
import { pagePathSchema } from './path.ts';

/** The longest address a redirect starts from. An old website's addresses can be long. */
export const OLD_ADDRESS_MAX_LENGTH = 400;

/** The most old addresses one list may bring over at once. */
export const MAX_REDIRECTS_AT_ONCE = 500;

/**
 * An address as it was asked for, in the one spelling redirects are kept in:
 * written out instead of percent-encoded, lower case, single slashes, no slash
 * at the end, and without what follows a `?` or `#`. An old website's address
 * may hold what a page's address may not: a dot, an underscore, an umlaut.
 * `undefined` for what cannot be an address at all.
 */
export function addressKey(asked: string): string | undefined {
  let path = asked.split(/[?#]/, 1)[0] ?? '';
  try {
    path = decodeURI(path);
  } catch {
    // Not a valid encoding. It is taken as it was written.
  }
  path = path
    .toLowerCase()
    .replace(/ /g, '%20')
    .replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/$/, '');
  if (!path.startsWith('/') || path.length > OLD_ADDRESS_MAX_LENGTH) return undefined;
  // Nothing that is not printed, and no upper case that lower-casing left behind.
  if (/[\s\p{Cc}]/u.test(path) || /[A-Z]/.test(path)) return undefined;
  return path;
}

/**
 * What a person typed as an old address: a path (`galerie.html`,
 * `/Galerie/`), or a whole address of the old website. Only its path counts:
 * the redirect is for this site's own host.
 */
export function oldAddressFrom(typed: string): string | undefined {
  const text = typed.trim();
  if (text === '') return undefined;
  if (/^https?:\/\//i.test(text)) {
    return URL.canParse(text) ? addressKey(new URL(text).pathname) : undefined;
  }
  return addressKey(text.startsWith('/') ? text : `/${text}`);
}

/** What a person typed as the page an address should lead to: `preise`, `/Preise/`. */
export function pagePathFromTyped(typed: string): string | undefined {
  const key = oldAddressFrom(typed);
  const parsed = pagePathSchema.safeParse(key);
  return parsed.success ? parsed.data : undefined;
}

/** Addresses of a site that are files of its own, not pages. Nothing ever leads away from them. */
const OWN_FILES: readonly string[] = ['/robots.txt', '/sitemap.xml'];

/**
 * Where a request for `asked` is sent before any page is drawn, or `undefined`
 * if it is answered where it is.
 *
 *   1. a redirect from that address, which `redirectFor` looks up by the
 *      address in its one spelling
 *   2. the one spelling itself, where a page could have it: `/Preise/` is
 *      `/preise`. The old system answered every spelling of every path with a
 *      page; here the other spellings lead to the one
 *
 * An address that no page could have and that no redirect starts from is left
 * alone: the page answers it with "not found".
 */
export async function addressLeadsTo(
  asked: string,
  redirectFor: (key: string) => Promise<string | undefined>,
): Promise<string | undefined> {
  const key = addressKey(asked);
  if (key === undefined || OWN_FILES.includes(key)) return undefined;
  const target = await redirectFor(key);
  if (target !== undefined) return target;
  return key !== asked && pagePathSchema.safeParse(key).success ? key : undefined;
}

export interface RedirectLine {
  from: string;
  to: string;
}

export interface UnreadableLine {
  /** Counted from 1, as a person counts the lines they pasted. */
  line: number;
  /** `two_addresses` (the line does not hold exactly two), `from_invalid`, `to_invalid`, `same_address`. */
  code: 'two_addresses' | 'from_invalid' | 'to_invalid' | 'same_address';
}

const SEPARATOR = /\s*(?:->|=>|→|[\t,;])\s*|\s+/;

/**
 * Reads a pasted list of old addresses and where each should lead, one pair per
 * line: `/galerie.html /portfolio`, with an arrow, a comma or a tab between
 * the two if the person likes. Empty lines are skipped. Every line that cannot
 * be read is named by its number; nothing is guessed.
 */
export function readRedirectLines(text: string): {
  /** Each pair with the number of the line it stood on, so a later complaint can name it. */
  lines: (RedirectLine & { line: number })[];
  unreadable: UnreadableLine[];
} {
  const lines: (RedirectLine & { line: number })[] = [];
  const unreadable: UnreadableLine[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const written = raw.trim();
    if (written === '') return;
    const line = index + 1;
    const parts = written.split(SEPARATOR).filter((part) => part !== '');
    const [first, second] = parts;
    if (parts.length !== 2 || first === undefined || second === undefined) {
      unreadable.push({ line, code: 'two_addresses' });
      return;
    }
    const from = oldAddressFrom(first);
    const to = pagePathFromTyped(second);
    if (from === undefined) unreadable.push({ line, code: 'from_invalid' });
    else if (to === undefined) unreadable.push({ line, code: 'to_invalid' });
    else if (from === to) unreadable.push({ line, code: 'same_address' });
    else lines.push({ line, from, to });
  });
  return { lines, unreadable };
}

/** A redirect as a command takes it: both addresses already in their one spelling. */
export const redirectLineSchema = z.strictObject({
  from: z
    .string()
    .max(OLD_ADDRESS_MAX_LENGTH, 'from_invalid')
    .refine((from) => addressKey(from) === from, 'from_invalid'),
  to: pagePathSchema,
});
