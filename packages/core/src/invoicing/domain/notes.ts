/**
 * The notes a document must carry when no VAT is charged on it (plan decision
 * 10, answered on 19 Nov 2026: "Draft them, I'll check"). DRAFT: standard
 * Austrian wording, not yet checked by Matt or the studio's tax adviser; the
 * admin says so wherever a studio sets its tax mode (`TAX_WORDING`). The words
 * are copied into a document's snapshot when it is issued, so changing them
 * changes no issued document.
 *
 * Pure code.
 */
import type { TaxMode } from './totals.ts';

/** Which edition of the wording this is, and whether anybody has checked it. */
export const TAX_WORDING = { edition: 1, status: 'draft' } as const;

const NOTES = {
  small_business: {
    de: 'Umsatzsteuerfrei aufgrund der Kleinunternehmerregelung (§ 6 Abs. 1 Z 27 UStG).',
    en: 'No VAT is charged: small business exemption under § 6 (1) 27 of the Austrian VAT Act (UStG).',
  },
  reverse_charge: {
    de: 'Übergang der Steuerschuld auf den Leistungsempfänger (Reverse Charge).',
    en: 'Reverse charge: the recipient of the service is liable for the VAT.',
  },
} as const;

/** The note for a document taxed in `mode`, in its language, or none for standard VAT. */
export function taxNote(mode: TaxMode, locale: 'de' | 'en'): string | null {
  return mode === 'standard' ? null : NOTES[mode][locale];
}
