/**
 * A studio's booking terms, built from its legal profile (ADR 0049). DRAFT:
 * drawn from the terms the old system showed for every studio, made neutral,
 * and not yet checked by Matt or a lawyer (`LEGAL_WORDING`). The rules that
 * vary by studio are not invented here: how long a booking can be moved or
 * cancelled is the booking type's own, and stated with it and in the
 * confirmation. Fees for a late cancellation are not stated: they wait for
 * Matt's decision.
 *
 * The words address nobody, as everything fixed on a studio's site does. Pure
 * code, typed blocks, through the one renderer.
 */
import type { Block } from './blocks.ts';
import type { LegalProfile } from './legal.ts';

type Inline = { type: 'text'; text: string };
type Node = Record<string, unknown>;

const text = (value: string): Inline => ({ type: 'text', text: value });
const h = (value: string): Node => ({
  type: 'heading',
  attrs: { level: 2 },
  content: [text(value)],
});
const p = (value: string): Node => ({ type: 'paragraph', content: [text(value)] });

export interface TermsPage {
  title: string;
  blocks: Block[];
}

const page = (title: string, content: Node[]): TermsPage => ({
  title,
  blocks: [{ type: 'rich-text', id: 'legal', body: { type: 'doc', content } } as Block],
});

function termsDe(profile: LegalProfile): TermsPage {
  const studio = profile.businessName;
  return page('Allgemeine Geschäftsbedingungen', [
    h('Geltung'),
    p(
      `Diese Bedingungen gelten für Fotoshootings, die bei ${studio} gebucht werden, über die Website oder auf anderem Weg. Abweichende Vereinbarungen gelten, wenn sie schriftlich getroffen wurden.`,
    ),
    h('Buchung'),
    p(
      'Eine Buchung über die Website ist verbindlich, sobald die Bestätigung per E-Mail eingetroffen ist. Wer bucht, gibt dabei Name und E-Mail-Adresse richtig an, damit Bestätigung und Erinnerung ankommen.',
    ),
    h('Preise und Zahlung'),
    p(
      'Es gilt der Preis, der bei der Buchung zum Shooting angegeben ist, einschließlich Umsatzsteuer, soweit sie anfällt. Bezahlt wird nach dem Shooting oder bei Lieferung der Fotografien, wenn nichts anderes vereinbart ist.',
    ),
    h('Verschieben und Absagen'),
    p(
      'Bis zu dem Zeitpunkt, der beim Shooting und in der Bestätigung genannt ist, lässt sich eine Buchung über den Link in der Bestätigung kostenlos verschieben oder absagen. Danach ist eine Änderung nur nach Absprache mit dem Studio möglich.',
    ),
    p(
      'Muss das Studio einen Termin absagen, bietet es einen neuen an. Bereits Bezahltes wird zurückerstattet, wenn kein neuer Termin zustande kommt.',
    ),
    h('Fotografien und Nutzung'),
    p(
      'Geliefert werden die ausgewählten Fotografien, bearbeitet wie vereinbart. Unbearbeitete Rohdaten werden nicht herausgegeben.',
    ),
    p(
      `Die Fotografien sind für den privaten Gebrauch bestimmt. Eine gewerbliche Nutzung oder Veröffentlichung braucht eine eigene Vereinbarung. Das Urheberrecht bleibt bei ${studio}.`,
    ),
    h('Veröffentlichung durch das Studio'),
    p(
      'Fotografien, auf denen Kundinnen und Kunden zu erkennen sind, zeigt das Studio nur mit deren Einwilligung, etwa auf der Website. Eine Einwilligung kann jederzeit mit Wirkung für die Zukunft widerrufen werden.',
    ),
    h('Recht'),
    p(
      `Es gilt das Recht des Staates, in dem das Studio seinen Sitz hat (${profile.country}). Zwingende Bestimmungen zum Schutz von Verbraucherinnen und Verbrauchern bleiben davon unberührt.`,
    ),
  ]);
}

function termsEn(profile: LegalProfile): TermsPage {
  const studio = profile.businessName;
  return page('Terms and conditions', [
    h('Scope'),
    p(
      `These terms apply to photo sessions booked with ${studio}, through the website or otherwise. Other arrangements apply where they were agreed in writing.`,
    ),
    h('Booking'),
    p(
      'A booking through the website is binding once its confirmation has arrived by email. Whoever books gives their name and email address correctly, so that the confirmation and the reminder arrive.',
    ),
    h('Prices and payment'),
    p(
      'The price stated with the session when it is booked applies, including VAT where it is charged. Payment is due after the session or when the photographs are delivered, unless agreed otherwise.',
    ),
    h('Moving and cancelling'),
    p(
      'Until the time stated with the session and in the confirmation, a booking can be moved or cancelled free of charge through the link in the confirmation. After that, it can be changed only by agreement with the studio.',
    ),
    p(
      'If the studio has to cancel a session, it offers a new date. Anything already paid is refunded if no new date is agreed.',
    ),
    h('Photographs and their use'),
    p(
      'The selected photographs are delivered, edited as agreed. Unedited raw files are not handed over.',
    ),
    p(
      `The photographs are for private use. Commercial use or publication needs an agreement of its own. The copyright remains with ${studio}.`,
    ),
    h('Publication by the studio'),
    p(
      'The studio shows photographs in which clients can be recognised, on the website for example, only with their consent. Consent can be withdrawn at any time, with effect for the future.',
    ),
    h('Law'),
    p(
      `The law of the country where the studio has its seat (${profile.country}) applies. Mandatory rules that protect consumers are not affected.`,
    ),
  ]);
}

/** The booking terms in one language, for a studio's profile. */
export function termsPage(locale: 'de' | 'en', profile: LegalProfile): TermsPage {
  return locale === 'de' ? termsDe(profile) : termsEn(profile);
}
