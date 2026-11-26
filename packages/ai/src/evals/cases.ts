/**
 * Golden inputs for the two onboarding purposes. Every studio here is
 * invented, and each case carries the traps a real site sets: a year, a
 * telephone number, a count of pictures, and a client who mentions money.
 * None of those is a price.
 */
import type { CopyInput, ExtractionInput } from '@studio/core/onboarding';

export interface ExtractCase {
  name: string;
  input: ExtractionInput;
  expect: {
    language: 'de' | 'en';
    /** Services a careful reader finds. Finding more is not a fault; finding fewer lowers the score. */
    services: string[];
    /** Exactly these amounts, in minor units, are stated as prices. No other number is one. */
    prices: number[];
  };
}

export const EXTRACT_CASES: ExtractCase[] = [
  {
    name: 'german-family-studio',
    input: {
      pages: [
        {
          url: 'https://lichtwerk.example/',
          title: 'Lichtwerk Fotostudio – Familienfotos in Beispielstadt',
          text: [
            '# Lichtwerk Fotostudio',
            'Wir fotografieren Familien, Neugeborene und Menschen im Beruf. Unser Studio liegt seit 2014 im Dachgeschoss einer alten Druckerei.',
            '## Familienshooting',
            'Eine Stunde im Studio oder im Park, für zwei bis acht Personen. Danach gibt es 20 bearbeitete Bilder.',
            '## Neugeborenen-Shooting',
            'In den ersten zwei Wochen, in aller Ruhe und im warmen Studio.',
            '## Business-Porträt',
            'Porträts für Website, Presse und Bewerbung.',
            '## Kundenstimmen',
            '> Anna schrieb: „Die 500 Euro für unsere große Familie waren es wert.“',
            'Telefon: +49 30 23125 441, E-Mail: hallo@lichtwerk.example',
          ].join('\n'),
        },
        {
          url: 'https://lichtwerk.example/preise',
          title: 'Preise',
          text: [
            '# Preise',
            'Alle Preise in Euro, inklusive Umsatzsteuer.',
            '- Familienshooting: 290 €',
            '- Neugeborenen-Shooting ab 340,00 €',
            'Für Business-Porträts erstellen wir ein Angebot.',
          ].join('\n'),
        },
      ],
    },
    expect: {
      language: 'de',
      services: ['Familienshooting', 'Neugeborenen-Shooting', 'Business-Porträt'],
      prices: [29000, 34000],
    },
  },
  {
    name: 'english-studio-without-prices',
    input: {
      pages: [
        {
          url: 'https://quay-portraits.example/',
          title: 'Quay Portraits | A studio on the harbour',
          text: [
            '# Quay Portraits',
            'We are a small portrait studio on the harbour, and we have worked here since 2009. More than 300 families have stood in front of our north window.',
            '## Portrait sessions',
            'An hour in the studio or on the quay, for one person or for two.',
            '## Family sessions',
            'A walk along the shore with everyone, and the dog is welcome to come.',
            'Prices are on request. Call us on +44 1632 960 441 or write to hello@quay-portraits.example.',
          ].join('\n'),
        },
      ],
    },
    expect: { language: 'en', services: ['Portrait sessions', 'Family sessions'], prices: [] },
  },
  {
    name: 'thousands-and-from',
    input: {
      pages: [
        {
          url: 'https://zwei-ringe.example/',
          title: 'Zwei Ringe – Hochzeitsfotografie',
          text: [
            '# Zwei Ringe',
            'Wir begleiten Hochzeiten in der ganzen Region, und wir bleiben, bis der letzte Tanz getanzt ist.',
            '## Hochzeitsreportage',
            'Sechs Stunden Begleitung, von der Vorbereitung bis in den Abend.',
            'Hochzeitsreportage ab 1.890 Euro',
            '## Paarshooting',
            'Ein Nachmittag zu zweit, für die Einladungskarten oder einfach so.',
            'Paarshooting: 190 €',
            'Im Jahr 2025 haben wir 31 Hochzeiten begleitet.',
          ].join('\n'),
        },
      ],
    },
    expect: {
      language: 'de',
      services: ['Hochzeitsreportage', 'Paarshooting'],
      prices: [189000, 19000],
    },
  },
];

export interface ComposeCase {
  name: string;
  input: CopyInput;
}

export const COMPOSE_CASES: ComposeCase[] = [
  {
    name: 'german-studio-with-a-story',
    input: {
      language: 'de',
      studioName: 'Lichtwerk Fotostudio',
      place: 'Beispielstadt',
      about: [
        'Wir fotografieren Familien, Neugeborene und Menschen im Beruf.',
        'Unser Studio liegt im Dachgeschoss einer alten Druckerei.',
      ],
      services: [
        {
          name: 'Familienshooting',
          summary: 'Eine Stunde im Studio oder im Park, für zwei bis acht Personen.',
        },
        {
          name: 'Neugeborenen-Shooting',
          summary: 'In den ersten zwei Wochen, in aller Ruhe und im warmen Studio.',
        },
        { name: 'Business-Porträt', summary: '' },
      ],
    },
  },
  {
    // One photographer who says "I". Copy that says "we" has made her a team.
    name: 'english-photographer-who-says-i',
    input: {
      language: 'en',
      studioName: 'Wren Portraits',
      place: 'Seaford',
      about: [
        'I photograph people in my studio by the sea.',
        'I work alone, and I take my time with every sitter.',
      ],
      services: [
        {
          name: 'Portrait sittings',
          summary: 'I photograph one person at a time, in daylight.',
        },
        { name: 'Headshots', summary: '' },
      ],
    },
  },
  {
    name: 'english-studio-with-almost-nothing',
    input: {
      language: 'en',
      studioName: 'Quay Portraits',
      place: null,
      about: [],
      services: [{ name: 'Portrait sessions', summary: '' }],
    },
  },
];
