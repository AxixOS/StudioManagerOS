/**
 * The wording of a studio's imprint and privacy policy, built from its legal
 * profile (plan decision 9). DRAFT: written by the platform, not yet checked by
 * Matt or a lawyer. It must be approved before any studio goes live, and the
 * admin says so wherever it shows these pages (`LEGAL_WORDING`).
 *
 * The words address nobody, as everything fixed on a studio's site does: the
 * tone is the studio's. Pure code, typed blocks: the pages go through the one
 * renderer like every other page.
 */
import type { Block } from './blocks.ts';
import type { LegalPageKind, LegalProfile } from './legal.ts';
import { termsPage } from './terms-texts.ts';

/**
 * Which edition of the wording this is, and whether anybody has checked it.
 * Edition 2 added the booking terms (`terms-texts.ts`, ADR 0049).
 */
export const LEGAL_WORDING = { edition: 2, status: 'draft' } as const;

type Inline = { type: 'text'; text: string; marks?: { type: 'link'; attrs: { href: string } }[] };
type Node = Record<string, unknown>;

const text = (value: string): Inline => ({ type: 'text', text: value });
const link = (value: string, href: string): Inline => ({
  type: 'text',
  text: value,
  marks: [{ type: 'link', attrs: { href } }],
});
const h = (value: string): Node => ({
  type: 'heading',
  attrs: { level: 2 },
  content: [text(value)],
});
const p = (...parts: (string | Inline)[]): Node => ({
  type: 'paragraph',
  content: parts.map((part) => (typeof part === 'string' ? text(part) : part)),
});
/** Lines of one paragraph, each on its own line: an address. */
const lines = (...values: (string | null)[]): Node[] =>
  values.filter((value): value is string => value !== null).map((value) => p(value));
const list = (...items: string[]): Node => ({
  type: 'bulletList',
  content: items.map((item) => ({ type: 'listItem', content: [p(item)] })),
});

export interface LegalPage {
  title: string;
  blocks: Block[];
}

const page = (title: string, content: Node[]): LegalPage => ({
  title,
  blocks: [{ type: 'rich-text', id: 'legal', body: { type: 'doc', content } } as Block],
});

const RIS = 'https://www.ris.bka.gv.at';
const DSB = 'https://www.dsb.gv.at';

function imprintDe(profile: LegalProfile): LegalPage {
  return page('Impressum', [
    h('Angaben nach § 5 ECG, § 14 UGB und § 25 MedienG'),
    ...lines(
      profile.businessName,
      profile.representative === profile.businessName
        ? null
        : `Inhaber/in bzw. vertreten durch: ${profile.representative}`,
      profile.street,
      `${profile.postcode} ${profile.city}, ${profile.country}`,
    ),
    p('E-Mail: ', link(profile.email, `mailto:${profile.email}`)),
    ...(profile.phone === null ? [] : [p(`Telefon: ${profile.phone}`)]),
    ...(profile.vatId === null ? [] : [p(`UID-Nummer: ${profile.vatId}`)]),
    ...(profile.registerNumber === null || profile.registerCourt === null
      ? []
      : [
          p(
            `Firmenbuchnummer: ${profile.registerNumber}, Firmenbuchgericht: ${profile.registerCourt}`,
          ),
        ]),
    ...(profile.gisaNumber === null ? [] : [p(`GISA-Zahl: ${profile.gisaNumber}`)]),
    h('Gewerbe und Aufsicht'),
    p(`Gewerbe: ${profile.trade}`),
    p(`Gewerbebehörde: ${profile.tradeAuthority}`),
    ...(profile.chamber === null ? [] : [p(`Mitglied der ${profile.chamber}`)]),
    p(
      'Gewerberechtliche Vorschriften: Gewerbeordnung, abrufbar unter ',
      link('www.ris.bka.gv.at', RIS),
    ),
    h('Medieninhaber und Blattlinie'),
    p(`Medieninhaber: ${profile.businessName}. ${profile.editorialLine}`),
    h('Urheberrecht'),
    p(
      `Die Fotografien und Texte dieser Website sind urheberrechtlich geschützt. Eine Verwendung ist nur mit Zustimmung von ${profile.businessName} erlaubt.`,
    ),
  ]);
}

function imprintEn(profile: LegalProfile): LegalPage {
  return page('Imprint', [
    h('Information under § 5 ECG, § 14 UGB and § 25 MedienG (Austria)'),
    ...lines(
      profile.businessName,
      profile.representative === profile.businessName
        ? null
        : `Owner or represented by: ${profile.representative}`,
      profile.street,
      `${profile.postcode} ${profile.city}, ${profile.country}`,
    ),
    p('Email: ', link(profile.email, `mailto:${profile.email}`)),
    ...(profile.phone === null ? [] : [p(`Telephone: ${profile.phone}`)]),
    ...(profile.vatId === null ? [] : [p(`VAT number: ${profile.vatId}`)]),
    ...(profile.registerNumber === null || profile.registerCourt === null
      ? []
      : [
          p(
            `Company register number: ${profile.registerNumber}, register court: ${profile.registerCourt}`,
          ),
        ]),
    ...(profile.gisaNumber === null ? [] : [p(`GISA number: ${profile.gisaNumber}`)]),
    h('Trade and supervision'),
    p(`Trade: ${profile.trade}`),
    p(`Trade authority: ${profile.tradeAuthority}`),
    ...(profile.chamber === null ? [] : [p(`Member of the ${profile.chamber}`)]),
    p(
      'Professional rules: Austrian Trade Regulation Act (Gewerbeordnung), at ',
      link('www.ris.bka.gv.at', RIS),
    ),
    h('Media owner and editorial line'),
    p(`Media owner: ${profile.businessName}. ${profile.editorialLine}`),
    h('Copyright'),
    p(
      `The photographs and texts on this website are protected by copyright. They may be used only with the consent of ${profile.businessName}.`,
    ),
  ]);
}

function privacyDe(profile: LegalProfile, analytics: boolean): LegalPage {
  return page('Datenschutzerklärung', [
    h('Verantwortlich'),
    ...lines(
      profile.businessName,
      profile.street,
      `${profile.postcode} ${profile.city}, ${profile.country}`,
    ),
    p('E-Mail: ', link(profile.email, `mailto:${profile.email}`)),
    h('Aufruf der Website'),
    p(
      'Beim Aufruf der Website verarbeitet der Server die technisch notwendigen Daten: IP-Adresse, Zeitpunkt, aufgerufene Adresse und Angaben zum Browser. Diese Daten dienen dazu, die Website auszuliefern und vor Missbrauch zu schützen. Rechtsgrundlage ist das berechtigte Interesse am sicheren Betrieb (Art. 6 Abs. 1 lit. f DSGVO).',
    ),
    h('Kontaktaufnahme'),
    p(
      'Wer per E-Mail oder Telefon Kontakt aufnimmt, dessen Angaben werden zur Bearbeitung der Anfrage und für Anschlussfragen verarbeitet (Art. 6 Abs. 1 lit. b DSGVO). Diese Angaben werden nicht ohne Einwilligung weitergegeben.',
    ),
    h('Fotografien'),
    p(
      'Fotografien, auf denen Personen zu erkennen sind, werden nur mit deren Einwilligung veröffentlicht. Eine Einwilligung kann jederzeit mit Wirkung für die Zukunft widerrufen werden.',
    ),
    h('Cookies und Analyse'),
    analytics
      ? p(
          'Mit Einwilligung wird Google Analytics der Google Ireland Limited eingesetzt, um zu verstehen, wie die Website genutzt wird. Das Programm wird erst geladen, nachdem im Hinweis zugestimmt wurde. Die Einwilligung kann jederzeit über „Cookie-Einstellungen“ am Ende jeder Seite widerrufen werden (Art. 6 Abs. 1 lit. a DSGVO). Dabei können Daten in die USA übermittelt werden; Google ist nach dem EU-US Data Privacy Framework zertifiziert.',
        )
      : p('Diese Website setzt keine Cookies zur Analyse oder zu Werbezwecken.'),
    h('Dienstleister'),
    p(
      'Die Website und ihre Fotografien werden bei Dienstleistern gespeichert und ausgeliefert, die im Auftrag und nach Weisung verarbeiten (Art. 28 DSGVO).',
    ),
    h('Speicherdauer'),
    p(
      'Daten werden nur so lange gespeichert, wie es für den Zweck nötig ist oder gesetzliche Aufbewahrungspflichten es verlangen.',
    ),
    h('Rechte'),
    list(
      'Auskunft über die gespeicherten Daten',
      'Berichtigung, Löschung und Einschränkung der Verarbeitung',
      'Datenübertragbarkeit und Widerspruch',
      'Widerruf einer Einwilligung, mit Wirkung für die Zukunft',
    ),
    p(
      'Beschwerden können bei der Österreichischen Datenschutzbehörde eingebracht werden: ',
      link('www.dsb.gv.at', DSB),
    ),
  ]);
}

function privacyEn(profile: LegalProfile, analytics: boolean): LegalPage {
  return page('Privacy policy', [
    h('Controller'),
    ...lines(
      profile.businessName,
      profile.street,
      `${profile.postcode} ${profile.city}, ${profile.country}`,
    ),
    p('Email: ', link(profile.email, `mailto:${profile.email}`)),
    h('Visiting the website'),
    p(
      'When the website is visited, the server processes the data it technically needs: the IP address, the time, the address visited and details of the browser. They are used to deliver the website and to protect it from misuse. The legal basis is the legitimate interest in running it securely (Art. 6(1)(f) GDPR).',
    ),
    h('Getting in touch'),
    p(
      'The details of anybody who writes or calls are processed to answer the enquiry and any questions that follow (Art. 6(1)(b) GDPR). They are not passed on without consent.',
    ),
    h('Photographs'),
    p(
      'Photographs in which people can be recognised are published only with their consent. Consent can be withdrawn at any time, with effect for the future.',
    ),
    h('Cookies and analytics'),
    analytics
      ? p(
          'With consent, Google Analytics by Google Ireland Limited is used to understand how the website is used. It is loaded only after consent is given in the notice. Consent can be withdrawn at any time through "Cookie settings" at the end of every page (Art. 6(1)(a) GDPR). Data may be transferred to the USA; Google is certified under the EU-US Data Privacy Framework.',
        )
      : p('This website sets no cookies for analytics or advertising.'),
    h('Service providers'),
    p(
      'The website and its photographs are stored and delivered by service providers who process data on behalf and on instruction (Art. 28 GDPR).',
    ),
    h('How long data is kept'),
    p(
      'Data is kept only as long as its purpose needs, or as long as the law requires it to be kept.',
    ),
    h('Rights'),
    list(
      'Access to the data that is stored',
      'Correction, erasure and restriction of processing',
      'Data portability and objection',
      'Withdrawal of consent, with effect for the future',
    ),
    p(
      'Complaints can be made to the Austrian Data Protection Authority: ',
      link('www.dsb.gv.at', DSB),
    ),
  ]);
}

/** The legal page of one kind, in one language, for a studio's profile. */
export function legalPage(
  kind: LegalPageKind,
  locale: 'de' | 'en',
  profile: LegalProfile,
  options: { analytics: boolean },
): LegalPage {
  if (kind === 'imprint') return locale === 'de' ? imprintDe(profile) : imprintEn(profile);
  if (kind === 'terms') return termsPage(locale, profile);
  return locale === 'de'
    ? privacyDe(profile, options.analytics)
    : privacyEn(profile, options.analytics);
}
