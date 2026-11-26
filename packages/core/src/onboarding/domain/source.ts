/**
 * The address of a studio's current website, as a person types it:
 * "lichtwerk.example", "www.lichtwerk.example/start", "https://…".
 *
 * This only tidies it. Whether the address is on the public internet, and
 * whether anything answers there, is found out by the reader when it goes
 * there, and told to the studio as it is.
 */
import { z } from 'zod';

/** The typed address as a full one, or nothing if it cannot be a website's address. */
export function tidySourceUrl(typed: string): string | undefined {
  const trimmed = typed.trim();
  if (trimmed === '' || /\s/.test(trimmed)) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!URL.canParse(withScheme)) return undefined;
  const url = new URL(withScheme);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  // An address with a name and a password in it is somebody's login, not a website to read.
  if (url.username !== '' || url.password !== '' || url.hostname === '') return undefined;
  return `${url.origin}${url.pathname}`;
}

export const sourceUrlSchema = z
  .string()
  .trim()
  .min(1, 'address_missing')
  .max(300, 'address_too_long')
  .transform((typed, context) => {
    const tidy = tidySourceUrl(typed);
    if (tidy === undefined) {
      context.addIssue({ code: 'custom', message: 'address_invalid' });
      return z.NEVER;
    }
    return tidy;
  });
