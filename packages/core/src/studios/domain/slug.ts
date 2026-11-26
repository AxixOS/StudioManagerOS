/**
 * A studio's slug is its address: `/studio/<slug>` in the admin and
 * `<slug>.<sites domain>` for its first public site. So it follows host-name
 * rules, and names the platform needs for itself are not available.
 */
import { z } from 'zod';

export const RESERVED_SLUGS: readonly string[] = [
  'admin',
  'api',
  'app',
  'assets',
  'auth',
  'billing',
  'blog',
  'cdn',
  'dashboard',
  'docs',
  'help',
  'in',
  'join',
  'mail',
  'mcp',
  'new',
  'portal',
  'sandbox',
  'sign-in',
  'static',
  'status',
  'studio',
  'studios',
  'support',
  'www',
];

const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'slug_too_short')
  .max(40, 'slug_too_long')
  .regex(SLUG, 'slug_invalid')
  .refine((slug) => !slug.includes('--'), 'slug_invalid')
  .refine((slug) => !RESERVED_SLUGS.includes(slug), 'slug_reserved');

/** Common letters that have no plain-ASCII decomposition. */
const TRANSLITERATE: Record<string, string> = {
  ä: 'ae',
  ö: 'oe',
  ü: 'ue',
  ß: 'ss',
  æ: 'ae',
  ø: 'o',
  å: 'a',
  ł: 'l',
};

/** Suggests a slug from a studio name: "Atelier Nörd & Söhne" → "atelier-noerd-soehne". */
export function slugify(name: string): string {
  const ascii = name
    .toLowerCase()
    .replace(/[äöüßæøåł]/g, (letter) => TRANSLITERATE[letter] ?? letter)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');
  return ascii
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}
