/**
 * The guard between a model and a draft. Each test hands it an answer a model
 * could give and the pages it was shown, and looks at what is left.
 */
import { describe, expect, it } from 'vitest';
import { confirm, flat, languageOf } from './confirm.ts';
import type { Extraction, ReadPage } from './facts.ts';

const pages: ReadPage[] = [
  {
    url: 'https://lichtwerk.example/',
    title: 'Lichtwerk Fotostudio – Familienfotos in Beispielstadt',
    text: [
      '# Lichtwerk Fotostudio',
      'Wir fotografieren Familien, Neugeborene und Menschen im Beruf, mitten in Beispielstadt.',
      'Unser Studio liegt im Dachgeschoss einer alten Druckerei.',
      '## Familienshooting',
      'Eine Stunde im Studio oder im Park, für zwei bis acht Personen.',
      '## Business-Porträt',
      'Porträts für Website und Bewerbung.',
      'Schreib uns: hallo@lichtwerk.example oder ruf an: +49 30 23125 441',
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
      '- Business-Porträt ab 1.890 Euro für Teams',
      '- Gutschein 49,50',
      'Kundin Anna schrieb: „Die 500 Euro waren es wert.“',
    ].join('\n'),
  },
];

const answer = (change: Partial<Extraction> = {}): Extraction => ({
  language: 'de',
  studioName: 'Lichtwerk Fotostudio',
  place: 'Beispielstadt',
  about: ['Unser Studio liegt im Dachgeschoss einer alten Druckerei.'],
  services: [
    {
      name: 'Familienshooting',
      summary: ['Eine Stunde im Studio oder im Park, für zwei bis acht Personen.'],
      prices: [
        {
          label: 'Familienshooting',
          amountMinor: 29000,
          currency: 'EUR',
          quote: 'Familienshooting: 290 €',
        },
      ],
    },
  ],
  email: 'hallo@lichtwerk.example',
  phone: '+49 30 23125 441',
  ...change,
});

const service = (
  name: string,
  prices: Extraction['services'][number]['prices'] = [],
  summary: string[] = [],
): Extraction['services'][number] => ({ name, summary, prices });

describe('what the pages say stays', () => {
  it('keeps a name, a place, a sentence, a contact and a price that are all on the pages', () => {
    const { facts, leftOut } = confirm(answer(), pages);
    expect(facts).toEqual({
      language: 'de',
      studioName: 'Lichtwerk Fotostudio',
      place: 'Beispielstadt',
      about: ['Unser Studio liegt im Dachgeschoss einer alten Druckerei.'],
      services: [
        {
          name: 'Familienshooting',
          summary: 'Eine Stunde im Studio oder im Park, für zwei bis acht Personen.',
          prices: [
            {
              label: 'Familienshooting',
              kind: 'fixed',
              amountMinor: 29000,
              currency: 'EUR',
              note: null,
            },
          ],
        },
      ],
      email: 'hallo@lichtwerk.example',
      phone: '+49 30 23125 441',
    });
    expect(leftOut).toEqual({ services: 0, prices: 0, details: 0 });
  });

  it('does not mind capitals, spacing, list marks or typographic quotes', () => {
    const { facts, leftOut } = confirm(
      answer({
        studioName: 'LICHTWERK   fotostudio',
        services: [
          service('familienshooting', [
            {
              label: 'Familienshooting',
              amountMinor: 29000,
              currency: 'EUR',
              quote: '- Familienshooting:   290 €',
            },
          ]),
        ],
      }),
      pages,
    );
    expect(facts.studioName).toBe('LICHTWERK fotostudio');
    expect(facts.services[0]?.prices).toHaveLength(1);
    expect(leftOut).toEqual({ services: 0, prices: 0, details: 0 });
  });

  it('reads "from" off the site’s own words, whatever the model called it', () => {
    const { facts } = confirm(
      answer({
        services: [
          service('Neugeborenen-Shooting', [
            {
              label: 'Neugeborenen-Shooting',
              amountMinor: 34000,
              currency: 'EUR',
              quote: 'Neugeborenen-Shooting ab 340,00 €',
            },
          ]),
          service('Business-Porträt', [
            {
              label: 'Business-Porträt',
              amountMinor: 189000,
              currency: 'EUR',
              quote: 'Business-Porträt ab 1.890 Euro für Teams',
            },
          ]),
          service('Familienshooting', [
            {
              label: 'Familienshooting',
              amountMinor: 29000,
              currency: 'EUR',
              quote: 'Familienshooting: 290 €',
            },
          ]),
        ],
      }),
      pages,
    );
    expect(facts.services.map((entry) => [entry.name, entry.prices[0]?.kind])).toEqual([
      ['Neugeborenen-Shooting', 'from'],
      ['Business-Porträt', 'from'],
      ['Familienshooting', 'fixed'],
    ]);
  });
});

describe('what the pages do not say is left out, and counted', () => {
  const priced = (amountMinor: number, quote: string, currency: 'EUR' | 'GBP' = 'EUR') =>
    confirm(
      answer({
        services: [
          service('Familienshooting', [
            { label: 'Familienshooting', amountMinor, currency, quote },
          ]),
        ],
      }),
      pages,
    );

  it('a price whose line is not on any page', () => {
    const { facts, leftOut } = priced(25000, 'Familienshooting: 250 €');
    expect(facts.services[0]?.prices).toEqual([]);
    expect(leftOut.prices).toBe(1);
  });

  it('a price whose line is real but states another amount', () => {
    // The line says 290. The model says 2900, 29, and 289.
    for (const invented of [290000, 2900, 28900]) {
      const { facts, leftOut } = priced(invented, 'Familienshooting: 290 €');
      expect(facts.services[0]?.prices, String(invented)).toEqual([]);
      expect(leftOut.prices).toBe(1);
    }
  });

  it('a price in a currency the page never names', () => {
    const { facts, leftOut } = priced(29000, 'Familienshooting: 290 €', 'GBP');
    expect(facts.services[0]?.prices).toEqual([]);
    expect(leftOut.prices).toBe(1);
  });

  it('a name the model gives a price that its line does not: the line’s own name stays', () => {
    const { facts, leftOut } = confirm(
      answer({
        services: [
          service('Familienshooting', [
            {
              label: 'Premium-Paket mit Album',
              amountMinor: 29000,
              currency: 'EUR',
              quote: 'Familienshooting: 290 €',
            },
          ]),
        ],
      }),
      pages,
    );
    expect(facts.services[0]?.prices.map((price) => price.label)).toEqual(['Familienshooting']);
    expect(JSON.stringify(facts)).not.toContain('Premium');
    expect(leftOut.prices).toBe(0);
  });

  it('a number with no currency next to it, whatever the page says elsewhere', () => {
    // The page says "Alle Preise in Euro" and "Gutschein 49,50". That is not "49,50 €".
    const { facts, leftOut } = priced(4950, 'Gutschein 49,50');
    expect(facts.services[0]?.prices).toEqual([]);
    expect(leftOut.prices).toBe(1);
  });

  it('what a client says in quotation marks: a remark is not the studio’s price', () => {
    const { facts, leftOut } = priced(50000, 'Die 500 Euro waren es wert.');
    expect(facts.services[0]?.prices).toEqual([]);
    expect(leftOut.prices).toBe(1);
  });

  it('a service the site does not offer, with everything hung on it', () => {
    const { facts, leftOut } = confirm(
      answer({
        services: [
          service('Hochzeitsreportage', [
            {
              label: 'Hochzeitsreportage',
              amountMinor: 29000,
              currency: 'EUR',
              quote: 'Familienshooting: 290 €',
            },
          ]),
          service('Familienshooting'),
        ],
      }),
      pages,
    );
    expect(facts.services.map((entry) => entry.name)).toEqual(['Familienshooting']);
    expect(leftOut).toMatchObject({ services: 1, prices: 1 });
  });

  it('a sentence the site does not say: the service stays, the sentence goes', () => {
    const { facts } = confirm(
      answer({
        about: ['Preisgekröntes Studio mit 20 Jahren Erfahrung.'],
        services: [
          service(
            'Familienshooting',
            [],
            [
              'Eine Stunde im Studio oder im Park, für zwei bis acht Personen.',
              'Das beliebteste Shooting der Stadt.',
            ],
          ),
        ],
      }),
      pages,
    );
    expect(facts.about).toEqual([]);
    expect(facts.services[0]?.summary).toBe(
      'Eine Stunde im Studio oder im Park, für zwei bis acht Personen.',
    );
  });

  it('a name, a place, an address or a number that is not there', () => {
    const { facts, leftOut } = confirm(
      answer({
        studioName: 'Atelier Sonnenschein',
        place: 'Wien',
        email: 'kontakt@lichtwerk.example',
        phone: '+49 30 99999 000',
      }),
      pages,
    );
    expect(facts).toMatchObject({ studioName: null, place: null, email: null, phone: null });
    expect(leftOut.details).toBe(4);
  });

  it('says a service once, however often the model names it', () => {
    const { facts, leftOut } = confirm(
      answer({ services: [service('Familienshooting'), service('FAMILIENSHOOTING')] }),
      pages,
    );
    expect(facts.services).toHaveLength(1);
    expect(leftOut.services).toBe(0);
  });
});

describe('a price is read off its own line', () => {
  const claim = (
    name: string,
    label: string,
    amountMinor: number,
    quote: string,
    on: ReadPage[] = pages,
  ) =>
    confirm(
      answer({ services: [service(name, [{ label, amountMinor, currency: 'EUR', quote }])] }),
      on,
    );

  it('keeps the words the line adds: a price for teams stays a price for teams', () => {
    const { facts } = claim(
      'Business-Porträt',
      'Business-Porträt',
      189000,
      'Business-Porträt ab 1.890 Euro für Teams',
    );
    expect(facts.services[0]?.prices).toEqual([
      {
        label: 'Business-Porträt',
        kind: 'from',
        amountMinor: 189000,
        currency: 'EUR',
        note: 'für Teams',
      },
    ]);
  });

  it('cannot be shortened by a short quote: the line still says "ab" and "für Teams"', () => {
    const { facts } = claim('Business-Porträt', 'Business-Porträt', 189000, '1.890 Euro');
    expect(facts.services[0]?.prices[0]).toMatchObject({ kind: 'from', note: 'für Teams' });
  });

  const cards: ReadPage[] = [
    {
      url: 'https://lichtwerk.example/angebot',
      title: 'Angebot',
      text: [
        '# Angebot',
        '## Hochzeit',
        'Ein ganzer Tag, von der Vorbereitung bis zum Tanz.',
        'ab 1.900 €',
        '## Familienshooting Mini',
        '20 Minuten im Studio.',
        '90 €',
        '> „Für 150 € haben wir Bilder fürs Leben bekommen“, schrieb Familie Berger.',
      ].join('\n'),
    },
  ];

  it('takes the heading it stands under, when the line is only a price', () => {
    const { facts } = claim('Hochzeit', 'Hochzeit', 190000, 'ab 1.900 €', cards);
    expect(facts.services[0]?.prices).toEqual([
      { label: 'Hochzeit', kind: 'from', amountMinor: 190000, currency: 'EUR', note: null },
    ]);
  });

  it('finds its heading above a long description, and never looks past it to an earlier one', () => {
    const long: ReadPage[] = [
      {
        url: 'https://lichtwerk.example/hochzeit',
        title: 'Hochzeit',
        text: [
          '## Verlobung',
          'Eine Stunde zu zweit.',
          '## Hochzeit',
          'Ein ganzer Tag.',
          '- Vorgespräch',
          '- Begleitung von der Vorbereitung bis zum Tanz',
          '- 400 bearbeitete Bilder',
          '- Online-Galerie',
          '- Fotobuch',
          'ab 1.900 €',
        ].join('\n'),
      },
    ];
    expect(
      claim('Hochzeit', 'Hochzeit', 190000, 'ab 1.900 €', long).facts.services[0]?.prices,
    ).toHaveLength(1);
    // "Verlobung" is a heading too, but the price does not stand under it.
    const wrong = claim('Verlobung', 'Verlobung', 190000, 'ab 1.900 €', long);
    expect(wrong.facts.services[0]?.prices).toEqual([]);
    expect(wrong.leftOut.prices).toBe(1);
  });

  it('is left out when the model hangs it on another heading than the one it stands under', () => {
    // 90 € stands under "Familienshooting Mini". It is not the price of a wedding.
    const { facts, leftOut } = claim('Hochzeit', 'Hochzeit', 9000, '90 €', cards);
    expect(facts.services[0]?.prices).toEqual([]);
    expect(leftOut.prices).toBe(1);
  });

  it('is never taken from a line the reader marked as a quotation', () => {
    const { facts, leftOut } = claim(
      'Hochzeit',
      'Hochzeit',
      15000,
      'Für 150 € haben wir Bilder fürs Leben bekommen',
      cards,
    );
    expect(facts.services[0]?.prices).toEqual([]);
    expect(leftOut.prices).toBe(1);
  });
});

describe('the language of a site', () => {
  it('is read from its own words', () => {
    expect(languageOf(pages)).toBe('de');
    expect(
      languageOf([
        {
          url: 'https://x.example/',
          title: 'Portraits',
          text: 'We photograph families and the people of our town. The studio is open for you and your dog, with time for a cup of tea and a walk to the shore.',
        },
      ]),
    ).toBe('en');
  });

  it('is left open when there is too little to go on, and then the model’s word counts', () => {
    const thin: ReadPage[] = [{ url: 'https://x.example/', title: 'Foto', text: 'Foto Atelier' }];
    expect(languageOf(thin)).toBeUndefined();
    expect(confirm(answer({ language: 'en' }), thin).facts.language).toBe('en');
    // With enough text, the pages decide and not the model.
    expect(confirm(answer({ language: 'en' }), pages).facts.language).toBe('de');
  });
});

describe('comparing text', () => {
  it('ignores what a reader would not call a difference', () => {
    expect(flat('## Familien–Shooting')).toBe(flat('familien-shooting'));
    expect(flat('„Die 500 Euro“')).toBe(flat('"die 500   euro"'));
    expect(flat('- Punkt eins')).toBe('punkt eins');
  });
});
