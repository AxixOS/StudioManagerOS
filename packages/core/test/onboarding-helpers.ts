/**
 * What the onboarding tests share: the pages of an invented studio's website,
 * an honest reading of them, and the first steps of a run.
 */
import { commands } from '../src/commands.ts';
import type { Extraction } from '../src/onboarding/domain/index.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

export const T0 = new Date('2026-11-15T10:00:00Z');
export const after = (seconds: number): Date => new Date(T0.getTime() + seconds * 1000);

export const pages = [
  {
    url: 'https://lichtwerk.example/',
    title: 'Lichtwerk Fotostudio',
    text: [
      '# Lichtwerk Fotostudio',
      'Wir fotografieren Familien und Menschen im Beruf, mitten in Beispielstadt, und wir nehmen uns Zeit für jedes Bild.',
      'Unser Studio liegt im Dachgeschoss einer alten Druckerei, und das Licht ist den ganzen Tag weich.',
      '## Familienshooting',
      'Eine Stunde im Studio oder im Park, für zwei bis acht Personen, mit einer Auswahl der Bilder am selben Tag.',
      '## Business-Porträt',
      'Porträts für Website und Bewerbung, im Studio oder im Büro.',
      'Schreib uns: hallo@lichtwerk.example',
    ].join('\n'),
  },
  {
    url: 'https://lichtwerk.example/preise',
    title: 'Preise',
    text: [
      '# Preise',
      'Alle Preise in Euro.',
      '- Familienshooting: 290 €',
      // A price for a variant. The honest reading below does not claim it; one test does.
      '- Business-Porträt für Teams ab 1.890 Euro',
    ].join('\n'),
  },
];

/** What a model that only copies would answer for those pages. */
export const honest: Extraction = {
  language: 'de',
  studioName: 'Lichtwerk Fotostudio',
  place: 'Beispielstadt',
  about: [
    'Unser Studio liegt im Dachgeschoss einer alten Druckerei, und das Licht ist den ganzen Tag weich.',
  ],
  services: [
    {
      name: 'Familienshooting',
      summary: [],
      prices: [
        {
          label: 'Familienshooting',
          amountMinor: 29000,
          currency: 'EUR',
          quote: 'Familienshooting: 290 €',
        },
      ],
    },
    { name: 'Business-Porträt', summary: [], prices: [] },
  ],
  email: 'hallo@lichtwerk.example',
  phone: null,
};

let counter = 0;

/** A studio of its own, for a test that counts attempts or reads the whole site. */
export const freshStudio = (): Promise<SiteHarness> => {
  counter += 1;
  return createSiteHarness(`onboard-${String(counter)}-${String(Date.now()).slice(-7)}`);
};

export const start = (studio: SiteHarness, at: Date, url = 'lichtwerk.example') =>
  run(studio.kernelAt(at).run(commands.onboarding.start, { url }, studio.owner));

/** A run that has read its pages and is waiting for a model's answer. */
export async function runWithPages(studio: SiteHarness, at: Date = T0) {
  const started = await start(studio, at);
  await run(
    studio.kernel.run(
      commands.onboarding.keepPages,
      { runId: started.id, pages, skipped: 1 },
      jobs(studio),
    ),
  );
  return started;
}

export const statusOf = (studio: SiteHarness) =>
  run(studio.kernel.run(commands.onboarding.status, {}, studio.owner));
