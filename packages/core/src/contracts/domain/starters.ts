/**
 * The templates a studio starts with (ADR 0058, plan decision 20): a
 * photography contract and the model release in the three kinds of the old studio site
 * (inventory §7.2), in German and
 * English. The old release could not be signed and was kept for nobody; here
 * each is a template a client signs.
 *
 * The wording is a draft until Matt or a lawyer has checked it
 * (`STARTER_WORDING`), and the admin says so on every template made from it.
 * A studio changes its copy as it likes; the starters themselves change only
 * here. They name no fee and no number a studio decides: those are fields.
 *
 * Pure code.
 */

export const STARTER_WORDING = { status: 'draft', checkedBy: null } as const;

export type StarterKey = 'photography' | 'release-family' | 'release-newborn' | 'release-business';
export type Starter = { key: StarterKey; locale: 'de' | 'en'; name: string; body: string };

const lines = (...paragraphs: string[]) => paragraphs.join('\n\n');

const PHOTOGRAPHY_EN = lines(
  '# Photography contract',
  'This contract is made between [Studio Name], [Studio Address], [City Name], [State/Country] ("the studio"), and [Client Name], [Client Email], [Client Phone] ("the client").',
  '# The session',
  'The studio photographs a [Session Type] session for the client on [Session Date] at [Session Location].',
  '# Fee and payment',
  'The fee for the session is [Total Fee]. A retainer of [Retainer Amount] is due when this contract is signed; it secures the date. The balance of [Balance Amount] is due by [Final Due Date]. The studio issues an invoice for each payment.',
  '# Moving the session',
  'Either party may move the session to another date by telling the other as early as possible. If the studio cannot photograph the session for reasons of its own, it offers a new date or refunds what the client has paid.',
  '# The photographs',
  "The studio chooses and edits the photographs and delivers them in an online gallery. The client receives the right to use the delivered photographs for private purposes. Commercial use needs the studio's agreement in writing. The studio remains the author of the photographs.",
  "# The studio's own use",
  "The studio uses photographs of the client for its portfolio, website or marketing only with the client's separate consent in a model release.",
  '# Liability',
  'The studio is liable for intent and gross negligence. If photographs are lost through a technical fault the studio could not foresee, its liability is limited to the fee paid.',
  '# Personal data',
  "The studio processes the client's personal data to carry out this contract, as its privacy policy describes.",
  '# Final provisions',
  'Changes to this contract are made in writing. Should a provision be invalid, the others remain in force. The contract is governed by the law of the studio’s country: [State/Country].',
  'Signed electronically on [Today].',
);

const PHOTOGRAPHY_DE = lines(
  '# Fotografievertrag',
  'Dieser Vertrag wird geschlossen zwischen [Studio Name], [Studio Address], [City Name], [State/Country] („das Studio“), und [Client Name], [Client Email], [Client Phone] („die Kundin oder der Kunde“).',
  '# Das Shooting',
  'Das Studio fotografiert für die Kundin oder den Kunden ein [Session Type]-Shooting am [Session Date] in [Session Location].',
  '# Honorar und Zahlung',
  'Das Honorar für das Shooting beträgt [Total Fee]. Eine Anzahlung von [Retainer Amount] ist mit der Unterzeichnung dieses Vertrags fällig; sie sichert den Termin. Der Restbetrag von [Balance Amount] ist bis [Final Due Date] fällig. Das Studio stellt für jede Zahlung eine Rechnung aus.',
  '# Verschieben des Termins',
  'Jede Seite kann das Shooting auf einen anderen Tag verschieben, wenn sie es der anderen so früh wie möglich mitteilt. Kann das Studio aus eigenen Gründen nicht fotografieren, bietet es einen neuen Termin an oder erstattet, was bereits bezahlt wurde.',
  '# Die Fotos',
  'Das Studio wählt und bearbeitet die Fotos und liefert sie in einer Online-Galerie. Die Kundin oder der Kunde erhält das Recht, die gelieferten Fotos für private Zwecke zu nutzen. Eine gewerbliche Nutzung bedarf der schriftlichen Zustimmung des Studios. Das Studio bleibt Urheber der Fotos.',
  '# Eigene Nutzung durch das Studio',
  'Das Studio verwendet Fotos der Kundin oder des Kunden für Portfolio, Website oder Werbung nur mit einer gesonderten Einwilligung in einer Modelfreigabe.',
  '# Haftung',
  'Das Studio haftet für Vorsatz und grobe Fahrlässigkeit. Gehen Fotos durch einen technischen Fehler verloren, den das Studio nicht vorhersehen konnte, ist die Haftung auf das bezahlte Honorar beschränkt.',
  '# Personenbezogene Daten',
  'Das Studio verarbeitet die personenbezogenen Daten der Kundin oder des Kunden, um diesen Vertrag zu erfüllen, wie in seiner Datenschutzerklärung beschrieben.',
  '# Schlussbestimmungen',
  'Änderungen dieses Vertrags erfolgen schriftlich. Ist eine Bestimmung unwirksam, bleiben die übrigen gültig. Es gilt das Recht des Landes, in dem das Studio seinen Sitz hat: [State/Country].',
  'Elektronisch unterzeichnet am [Today].',
);

const REVOKE_EN =
  'I can withdraw this consent at any time by writing to [Studio Email]. From then on the studio uses no further photographs of me; what was already printed or published before need not be withdrawn.';
const REVOKE_DE =
  'Ich kann diese Einwilligung jederzeit widerrufen, indem ich an [Studio Email] schreibe. Ab dann verwendet das Studio keine weiteren Fotos von mir; bereits Gedrucktes oder vorher Veröffentlichtes muss nicht zurückgezogen werden.';

const RELEASES: Starter[] = [
  {
    key: 'release-family',
    locale: 'en',
    name: 'Model release: family and lifestyle',
    body: lines(
      '# Model release: family and lifestyle',
      'I, [Client Name], grant [Studio Name] permission to use selected photographs from the [Session Type] session on [Session Date] for its portfolio, website, social media and marketing.',
      'The studio chooses the photographs with care and does not pass them to third parties for their own use.',
      REVOKE_EN,
      'Signed electronically on [Today].',
    ),
  },
  {
    key: 'release-family',
    locale: 'de',
    name: 'Modelfreigabe: Familie und Lifestyle',
    body: lines(
      '# Modelfreigabe: Familie und Lifestyle',
      'Ich, [Client Name], erteile [Studio Name] die Erlaubnis, ausgewählte Fotos aus dem [Session Type]-Shooting am [Session Date] für Portfolio, Website, Social Media und Werbung zu verwenden.',
      'Das Studio wählt die Fotos mit Sorgfalt aus und gibt sie nicht an Dritte zu deren eigener Nutzung weiter.',
      REVOKE_DE,
      'Elektronisch unterzeichnet am [Today].',
    ),
  },
  {
    key: 'release-newborn',
    locale: 'en',
    name: 'Model release: baby and newborn',
    body: lines(
      '# Model release: baby and newborn',
      'I, [Client Name], sign this release as a parent or guardian with the right to decide for my child.',
      'I am aware that photographs of my child are personal data that deserve particular care. I expressly grant [Studio Name] permission to use selected photographs of my child from the session on [Session Date] for its portfolio and marketing.',
      'The studio does not name my child, and does not pass the photographs to third parties.',
      REVOKE_EN,
      'Signed electronically on [Today].',
    ),
  },
  {
    key: 'release-newborn',
    locale: 'de',
    name: 'Modelfreigabe: Baby und Neugeborene',
    body: lines(
      '# Modelfreigabe: Baby und Neugeborene',
      'Ich, [Client Name], unterzeichne diese Freigabe als Elternteil oder Erziehungsberechtigte Person mit dem Recht, für mein Kind zu entscheiden.',
      'Mir ist bewusst, dass Fotos meines Kindes personenbezogene Daten sind, die besondere Sorgfalt verdienen. Ich erteile [Studio Name] ausdrücklich die Erlaubnis, ausgewählte Fotos meines Kindes aus dem Shooting am [Session Date] für Portfolio und Werbung zu verwenden.',
      'Das Studio nennt den Namen meines Kindes nicht und gibt die Fotos nicht an Dritte weiter.',
      REVOKE_DE,
      'Elektronisch unterzeichnet am [Today].',
    ),
  },
  {
    key: 'release-business',
    locale: 'en',
    name: 'Model release: business',
    body: lines(
      '# Model release: business',
      'I, [Client Name], for myself or for the company I represent, grant [Studio Name] the right to use the photographs from the session on [Session Date] for its own marketing, portfolio and references.',
      'The client may use the photographs commercially within the scope agreed in the photography contract.',
      REVOKE_EN,
      'Signed electronically on [Today].',
    ),
  },
  {
    key: 'release-business',
    locale: 'de',
    name: 'Modelfreigabe: Business',
    body: lines(
      '# Modelfreigabe: Business',
      'Ich, [Client Name], erteile für mich oder für das Unternehmen, das ich vertrete, [Studio Name] das Recht, die Fotos aus dem Shooting am [Session Date] für eigene Werbung, Portfolio und Referenzen zu nutzen.',
      'Die gewerbliche Nutzung durch den Auftraggeber ist im Umfang gestattet, der im Fotografievertrag vereinbart ist.',
      REVOKE_DE,
      'Elektronisch unterzeichnet am [Today].',
    ),
  },
];

/** Every starter, in both languages. */
export const STARTERS: readonly Starter[] = [
  { key: 'photography', locale: 'en', name: 'Photography contract', body: PHOTOGRAPHY_EN },
  { key: 'photography', locale: 'de', name: 'Fotografievertrag', body: PHOTOGRAPHY_DE },
  ...RELEASES,
];
