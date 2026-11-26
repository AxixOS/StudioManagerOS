/**
 * What a studio's site must say about who runs it, and where it says it
 * (plan decision 9). The profile holds the facts the Austrian rules ask for:
 * the E-Commerce-Gesetz (§ 5), the Unternehmensgesetzbuch (§ 14) and the
 * Mediengesetz (§ 25). The wording of the pages built from it is a draft that
 * Matt, or a lawyer, approves before any studio goes live (`legal-texts.ts`).
 *
 * Pure code: no clock and no database.
 */
import { z } from 'zod';

const line = (max: number) => z.string().trim().min(1).max(max);
const optionalLine = (max: number) => z.string().trim().min(1).max(max).nullable();

export const legalProfileSchema = z.strictObject({
  /** The business as registered: "Lichtwerk Fotostudio e.U.", or the owner's own name. */
  businessName: line(160),
  /** Who owns the business or represents it: the owner, or the managing directors. */
  representative: line(160),
  street: line(160),
  postcode: line(12),
  city: line(80),
  country: line(80),
  email: z.email().max(200),
  phone: optionalLine(40),
  /** The VAT number, where the business has one: ATU12345678. */
  vatId: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}[A-Z0-9]{2,12}$/, 'vat_id_invalid')
    .nullable(),
  /** The company register: its number and its court, both or neither. */
  registerNumber: optionalLine(40),
  registerCourt: optionalLine(120),
  /** The number of the trade licence in the Austrian register (GISA), where there is one. */
  gisaNumber: z
    .string()
    .trim()
    .regex(/^\d{4,12}$/, 'gisa_number_invalid')
    .nullable(),
  /** The trade the licence is for: "Berufsfotograf". */
  trade: line(160),
  /** The authority that oversees the trade: "Magistratisches Bezirksamt für den 7. Bezirk". */
  tradeAuthority: line(200),
  /** The chamber the business belongs to, where it is a member: "Wirtschaftskammer Wien". */
  chamber: optionalLine(200),
  /** What the website is about, in a sentence (§ 25 MedienG). */
  editorialLine: line(300),
});
export type LegalProfile = z.infer<typeof legalProfileSchema>;

/** A register number without its court, or the other way round, says nothing a reader can use. */
export function legalProfileProblems(profile: LegalProfile): string[] {
  return (profile.registerNumber === null) !== (profile.registerCourt === null)
    ? ['register_incomplete']
    : [];
}

/** The measurement ID of a Google Analytics 4 property: G-XXXXXXXXXX. */
export const analyticsIdSchema = z
  .string()
  .trim()
  .regex(/^G-[A-Z0-9]{4,16}$/, 'analytics_id_invalid');

/** The imprint, the privacy policy, and the booking terms while something can be booked (ADR 0049). */
export const LEGAL_PAGE_KINDS = ['imprint', 'privacy', 'terms'] as const;
export type LegalPageKind = (typeof LEGAL_PAGE_KINDS)[number];

const SLUGS: Record<'de' | 'en', Record<LegalPageKind, string>> = {
  de: { imprint: 'impressum', privacy: 'datenschutz', terms: 'agb' },
  en: { imprint: 'imprint', privacy: 'privacy', terms: 'terms' },
};

/**
 * Where a legal page lives: under the homepage of its language. A German site
 * whose home is `/` has `/impressum`; its English side under `/en` has
 * `/en/imprint`.
 */
export function legalPath(home: string, locale: 'de' | 'en', kind: LegalPageKind): string {
  const base = home === '/' ? '' : home;
  return `${base}/${SLUGS[locale][kind]}`;
}

/** Which legal page an address is, among the homes a site has, if any. */
export function legalPageAt(
  homes: readonly { locale: 'de' | 'en'; path: string }[],
  address: string,
): { kind: LegalPageKind; locale: 'de' | 'en' } | undefined {
  for (const home of homes) {
    for (const kind of LEGAL_PAGE_KINDS) {
      if (legalPath(home.path, home.locale, kind) === address) {
        return { kind, locale: home.locale };
      }
    }
  }
  return undefined;
}
