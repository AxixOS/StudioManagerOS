/**
 * Atelier Nord (demo): sessions, prices in two languages, portfolio and
 * contact. Every name, price and telephone number here is invented.
 */
import { fixed, from, h, link, onRequest, p, picture, text, type DemoPage } from './build.ts';

const SAMPLE = '(Beispielbild)';
const MAIL = 'hallo@atelier-nord.example';

const included = text(
  p(
    'Ein Vorgespräch, das Shooting selbst, die Bearbeitung der ausgewählten Bilder und eine Online-Galerie zum Herunterladen.',
  ),
);

export const atelierNordPages: DemoPage[] = [
  {
    key: 'sessions',
    locale: 'de',
    path: '/fotoshootings',
    navOrder: 1,
    title: 'Fotoshootings',
    seoTitle: null,
    seoDescription:
      'Familie, Neugeborene, Babybauch und Business: die Shootings von Atelier Nord, einem erfundenen Beispielstudio.',
    blocks: [
      {
        type: 'hero',
        id: 'start',
        heading: 'Fotoshootings',
        text: 'Jedes Shooting beginnt mit einem Gespräch. Erst danach entscheiden wir gemeinsam, wo und wie fotografiert wird.',
        image: picture('valley-wide', `Tal im Morgenrot ${SAMPLE}`),
        actions: [{ label: 'Preise ansehen', href: '/preise' }],
      },
      {
        type: 'services',
        id: 'arten',
        heading: 'Vier Arten von Shootings',
        items: [
          {
            title: 'Familie',
            text: 'Eine Stunde, bei Ihnen zu Hause oder im Park. Für zwei bis acht Personen.',
            image: picture('meadow-landscape', `Sommerwiese im Gegenlicht ${SAMPLE}`),
          },
          {
            title: 'Neugeborene',
            text: 'In den ersten zwei Wochen, in aller Ruhe und im warmen Studio.',
            image: picture('mist-square', `Hügel im Morgennebel ${SAMPLE}`),
          },
          {
            title: 'Business',
            text: 'Porträts für Website, Presse und Bewerbung. Auch bei Ihnen im Büro.',
            image: picture('ridge-landscape', `Bergkette unter klarem Himmel ${SAMPLE}`),
            href: '/fotoshootings/business',
          },
          {
            title: 'Babybauch',
            text: 'Zwischen der 30. und der 36. Woche, allein, zu zweit oder mit den Geschwistern.',
            image: picture('coast-landscape', `Küste in der Abenddämmerung ${SAMPLE}`),
          },
        ],
      },
      {
        type: 'faq',
        id: 'fragen',
        heading: 'Häufige Fragen',
        items: [
          {
            question: 'Wie lange dauert ein Shooting?',
            answer: text(
              p('Meist eine bis anderthalb Stunden. Bei Neugeborenen planen wir drei ein.'),
            ),
          },
          {
            question: 'Was sollen wir anziehen?',
            answer: text(
              p(
                'Etwas, worin Sie sich wohlfühlen. Ruhige Farben wirken besser als große Muster; im Vorgespräch gehen wir das gemeinsam durch.',
              ),
            ),
          },
          {
            question: 'Was passiert bei schlechtem Wetter?',
            answer: text(
              p('Wir verschieben kostenlos oder weichen ins Studio aus. Sie entscheiden.'),
            ),
          },
        ],
      },
    ],
  },
  {
    key: 'business',
    locale: 'de',
    path: '/fotoshootings/business',
    navOrder: null,
    title: 'Business-Fotos',
    seoTitle: 'Business-Fotos und Bewerbungsbilder – Atelier Nord (Demo)',
    seoDescription:
      'Porträts für Website, Presse und Bewerbung, im Studio oder bei Ihnen im Büro. Beispielseite eines erfundenen Studios.',
    blocks: [
      {
        type: 'hero',
        id: 'start',
        eyebrow: 'Fotoshootings',
        heading: 'Business-Porträts, die zu Ihnen passen',
        text: 'Für Ihre Website, für die Presse oder für die nächste Bewerbung. Im Studio oder bei Ihnen vor Ort.',
        image: picture('ridge-landscape', `Bergkette unter klarem Himmel ${SAMPLE}`),
        actions: [{ label: 'Termin anfragen', href: `mailto:${MAIL}` }],
      },
      {
        type: 'image-text',
        id: 'ablauf',
        heading: 'So läuft es ab',
        body: text(
          p(
            'Wir sprechen vorher kurz über Ihren Beruf und darüber, wo die Bilder erscheinen. Das Shooting dauert etwa 45 Minuten.',
          ),
          p('Die Auswahl treffen Sie noch im Studio, die fertigen Bilder kommen am nächsten Tag.'),
        ),
        image: picture('harbour-landscape', `Hafen bei Nacht ${SAMPLE}`),
        imageSide: 'start',
      },
      {
        type: 'price-list',
        id: 'preise',
        heading: 'Preise für Business-Fotos',
        groups: [
          {
            items: [
              {
                name: 'Einzelporträt',
                description: '45 Minuten, drei bearbeitete Bilder.',
                pricing: fixed(19000, 'EUR'),
              },
              {
                name: 'Team bis zehn Personen',
                description: 'Bei Ihnen vor Ort, ein Bild pro Person.',
                pricing: from(69000, 'EUR'),
              },
              { name: 'Reportage im Unternehmen', pricing: onRequest },
            ],
          },
        ],
        note: 'Beispielpreise eines erfundenen Studios, inklusive Umsatzsteuer.',
      },
      {
        type: 'cta',
        id: 'anfrage',
        heading: 'Fragen Sie einen Termin an',
        action: { label: 'E-Mail schreiben', href: `mailto:${MAIL}` },
      },
    ],
  },
  {
    key: 'prices',
    locale: 'de',
    path: '/preise',
    navOrder: 2,
    title: 'Preise',
    seoTitle: null,
    seoDescription:
      'Was ein Shooting bei Atelier Nord kostet. Beispielpreise eines erfundenen Studios.',
    blocks: [
      {
        type: 'price-list',
        id: 'preisliste',
        heading: 'Unsere Preise',
        intro: 'Jedes Shooting enthält ein Vorgespräch und eine Online-Galerie.',
        groups: [
          {
            title: 'Shootings',
            items: [
              {
                name: 'Familienshooting',
                description: 'Eine Stunde, zwanzig bearbeitete Bilder.',
                pricing: fixed(29000, 'EUR'),
              },
              {
                name: 'Neugeborenen-Shooting',
                description: 'Bis zu drei Stunden im Studio, fünfzehn bearbeitete Bilder.',
                pricing: fixed(34000, 'EUR'),
              },
              {
                name: 'Business-Porträt',
                description: '45 Minuten, drei bearbeitete Bilder.',
                pricing: from(19000, 'EUR'),
              },
            ],
          },
          {
            title: 'Babybauch',
            items: [
              {
                name: 'Babybauch-Shooting',
                description: 'Eine Stunde im Studio, zwölf bearbeitete Bilder.',
                pricing: from(24000, 'EUR'),
              },
              { name: 'Babybauch und Neugeborenes als Serie', pricing: onRequest },
            ],
          },
        ],
        note: 'Beispielpreise eines erfundenen Studios, inklusive Umsatzsteuer.',
      },
      {
        type: 'faq',
        id: 'fragen',
        heading: 'Fragen zu den Preisen',
        items: [
          { question: 'Was ist im Preis enthalten?', answer: included },
          {
            question: 'Wann bekommen wir die Bilder?',
            answer: text(
              p('Eine erste Auswahl nach 48 Stunden, die fertigen Bilder nach 14 Tagen.'),
            ),
          },
          {
            question: 'Können wir weitere Bilder dazukaufen?',
            answer: text(p('Ja, einzeln oder als ganze Serie. Den Preis nennen wir vorab.')),
          },
        ],
      },
      {
        type: 'cta',
        id: 'anfrage',
        heading: 'Noch unsicher, was passt?',
        text: 'Wir beraten Sie gern, bevor Sie sich entscheiden.',
        action: { label: 'Kontakt aufnehmen', href: '/kontakt' },
      },
    ],
  },
  {
    key: 'prices-en',
    locale: 'en',
    path: '/en/prices',
    navOrder: 1,
    translationOf: 'prices',
    title: 'Prices',
    seoTitle: null,
    seoDescription: 'What a session at Atelier Nord costs. Sample prices of an invented studio.',
    blocks: [
      {
        type: 'price-list',
        id: 'price-list',
        heading: 'Our prices',
        intro: 'Every session includes a conversation beforehand and an online gallery.',
        groups: [
          {
            title: 'Sessions',
            items: [
              {
                name: 'Family session',
                description: 'One hour, twenty edited photographs.',
                pricing: fixed(29000, 'EUR'),
              },
              {
                name: 'Newborn session',
                description: 'Up to three hours in the studio, fifteen edited photographs.',
                pricing: fixed(34000, 'EUR'),
              },
              {
                name: 'Business portrait',
                description: '45 minutes, three edited photographs.',
                pricing: from(19000, 'EUR'),
              },
            ],
          },
          {
            title: 'Maternity',
            items: [
              {
                name: 'Maternity session',
                description: 'One hour in the studio, twelve edited photographs.',
                pricing: from(24000, 'EUR'),
              },
              { name: 'Maternity and newborn as a series', pricing: onRequest },
            ],
          },
        ],
        note: 'Sample prices of an invented studio, including tax.',
      },
      {
        type: 'cta',
        id: 'enquiry',
        heading: 'Not sure what fits?',
        action: { label: 'Write to us', href: `mailto:${MAIL}` },
      },
    ],
  },
  {
    key: 'portfolio',
    locale: 'de',
    path: '/portfolio',
    navOrder: 3,
    title: 'Portfolio',
    seoTitle: null,
    seoDescription: 'Eine Auswahl aus den Arbeiten von Atelier Nord. Alle Bilder sind Beispiele.',
    blocks: [
      {
        type: 'portfolio',
        id: 'bilder',
        intro:
          'Jedes Bild behält sein eigenes Format. Die Motive sind gezeichnete Beispiele, keine echten Fotografien.',
        images: [
          picture('dunes-wide', `Dünen im warmen Abendlicht ${SAMPLE}`),
          picture('birch-portrait', `Birkenstämme im weichen Licht ${SAMPLE}`),
          picture('sun-square', `Tiefe Sonne über Hügeln ${SAMPLE}`),
          picture('coast-landscape', `Küste in der Abenddämmerung ${SAMPLE}`),
          picture('field-tall', `Feld im Abendlicht ${SAMPLE}`),
          picture('shore-wide', `Weites Ufer bei ruhiger See ${SAMPLE}`),
          picture('dusk-portrait', `Dämmerung über dem Wasser ${SAMPLE}`),
          picture('meadow-landscape', `Sommerwiese im Gegenlicht ${SAMPLE}`),
          picture('mist-square', `Hügel im Morgennebel ${SAMPLE}`),
          picture('lake-tall', `See unter weitem Himmel ${SAMPLE}`),
          picture('harbour-landscape', `Hafen bei Nacht ${SAMPLE}`),
          picture('tide-portrait', `Ablaufende Flut im Hochformat ${SAMPLE}`),
        ],
      },
      {
        type: 'video',
        id: 'film',
        heading: 'Ein Film zum Ansehen',
        provider: 'youtube',
        videoId: 'aqz-KE-bpKQ',
        title: 'Big Buck Bunny, ein freier Kurzfilm der Blender Foundation',
        poster: picture('valley-wide', `Tal im Morgenrot ${SAMPLE}`),
      },
    ],
  },
  {
    key: 'contact',
    locale: 'de',
    path: '/kontakt',
    navOrder: 5,
    title: 'Kontakt',
    seoTitle: null,
    seoDescription:
      'So erreichen Sie Atelier Nord. Adresse und Telefonnummer sind erfunden: Dies ist eine Demo.',
    blocks: [
      {
        type: 'rich-text',
        id: 'erreichen',
        body: text(
          h(2, 'So erreichen Sie uns'),
          p(
            'Am schnellsten per E-Mail an ',
            link(MAIL, `mailto:${MAIL}`),
            '. Wir antworten innerhalb eines Werktags.',
          ),
          p(
            'Telefon: ',
            link('030 23125 000', 'tel:+493023125000'),
            ' (Montag bis Freitag, 9 bis 17 Uhr)',
          ),
          h(3, 'Adresse'),
          p('Atelier Nord (Demo), Beispielweg 12, 00000 Beispielstadt'),
          p(
            'Adresse und Telefonnummer sind erfunden. Atelier Nord gibt es nicht: Es ist das Beispielstudio dieser Plattform.',
          ),
        ),
      },
      {
        type: 'form',
        id: 'warteliste',
        form: 'waiting-list',
        heading: 'Warteliste für Babybauch-Shootings',
        intro:
          'Die Termine im Frühjahr sind gefragt. Tragen Sie sich ein, und wir melden uns, sobald ein Termin frei wird.',
        asks: 'phone',
        thanks:
          'Danke! Sie stehen auf der Warteliste. Wir melden uns, sobald ein Termin frei wird.',
      },
      {
        type: 'cta',
        id: 'anfrage',
        heading: 'Lieber gleich schreiben?',
        action: { label: 'E-Mail schreiben', href: `mailto:${MAIL}` },
        secondaryAction: { label: 'Preise ansehen', href: '/preise' },
      },
    ],
  },
];
