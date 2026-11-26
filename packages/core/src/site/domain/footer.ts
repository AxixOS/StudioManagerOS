/**
 * What the foot of every page of a site says besides its legal links (ADR
 * 0062): the studio's address, opening hours and the links it wants there. A
 * site in two languages has a footer in each; a language without one shows
 * only the name and the legal links, as before.
 *
 * The old system's site carried this on every page. A studio's address and
 * number on every page is also what a local search looks for.
 */
import { z } from 'zod';
import { LOCALES, type Locale } from '../../studios/domain/settings.ts';
import { plainText, richTextSchema, type RichText } from './rich-text.ts';

/** Room for an address, opening hours and a list of links, not for a second page. */
export const FOOTER_MAX_CHARACTERS = 3000;

export const footerTextSchema = richTextSchema.refine(
  (document) => plainText(document).length <= FOOTER_MAX_CHARACTERS,
  'footer_too_long',
);

/** The footer of each language, as stored. */
export const footerSchema = z.partialRecord(z.enum(LOCALES), footerTextSchema);
export type Footer = z.infer<typeof footerSchema>;

/** The stored footers, or none where what is stored is not a footer any more. */
export function footersOf(stored: unknown): Footer {
  const parsed = footerSchema.safeParse(stored ?? {});
  return parsed.success ? parsed.data : {};
}

/** The footer of one language, or `null`. */
export const footerIn = (stored: unknown, locale: Locale): RichText | null =>
  footersOf(stored)[locale] ?? null;
