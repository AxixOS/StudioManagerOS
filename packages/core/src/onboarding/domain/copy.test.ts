/**
 * The second guard: copy a model wrote is kept only if it claims nothing the
 * facts do not contain. A number or a standing the studio's site never
 * mentioned throws the whole copy away.
 */
import { describe, expect, it } from 'vitest';
import { checkCopy, copyInputFrom, type CopyInput, type WrittenCopy } from './copy.ts';
import type { SiteFacts } from './facts.ts';
import { tidySourceUrl, sourceUrlSchema } from './source.ts';

const input: CopyInput = {
  language: 'de',
  studioName: 'Lichtwerk Fotostudio',
  place: 'Beispielstadt',
  about: ['Unser Studio liegt im Dachgeschoss einer alten Druckerei, gegründet 2014.'],
  services: [
    { name: 'Familienshooting', summary: 'Eine Stunde im Studio oder im Park.' },
    { name: 'Business-Porträt', summary: '' },
  ],
};

const written = (change: Partial<WrittenCopy> = {}): WrittenCopy => ({
  heroHeading: 'Familienfotos mit Ruhe',
  heroText: 'Im Dachgeschoss einer alten Druckerei entstehen Bilder ohne Eile.',
  servicesHeading: 'Was Lichtwerk fotografiert',
  services: [
    { name: 'Familienshooting', text: 'Im Studio oder im Park, mit Zeit für alle.' },
    { name: 'business-porträt', text: 'Porträts für Menschen im Beruf.' },
  ],
  aboutHeading: 'Das Studio',
  aboutText: 'Ein Dachgeschoss, viel Licht und eine alte Druckerei darunter.',
  closingHeading: 'Lust auf Bilder?',
  closingText: null,
  searchDescription: 'Lichtwerk Fotostudio in Beispielstadt: Familienfotos und Porträts.',
  ...change,
});

const problemsOf = (change: Partial<WrittenCopy>): string[] => {
  const result = checkCopy(written(change), input);
  return result.ok ? [] : result.problems;
};

describe('written copy that claims nothing new', () => {
  it('passes, and each text finds the service it belongs to', () => {
    const result = checkCopy(written(), input);
    if (!result.ok) throw new Error(result.problems.join(', '));
    expect(result.copy.heroHeading).toBe('Familienfotos mit Ruhe');
    // Under the name as the site spells it, whatever the model made of the capitals.
    expect([...result.copy.services.keys()]).toEqual(['Familienshooting', 'Business-Porträt']);
    expect(result.copy.about).toEqual({
      heading: 'Das Studio',
      text: 'Ein Dachgeschoss, viel Licht und eine alte Druckerei darunter.',
    });
    expect(result.copy.closing).toEqual({ heading: 'Lust auf Bilder?', text: null });
  });

  it('may repeat a number the site itself states', () => {
    expect(problemsOf({ aboutText: 'Seit 2014 im Dachgeschoss.' })).toEqual([]);
  });

  it('drops a text written for a service the facts do not name', () => {
    const result = checkCopy(
      written({ services: [{ name: 'Hochzeit', text: 'Der schönste Tag.' }] }),
      input,
    );
    if (!result.ok) throw new Error(result.problems.join(', '));
    expect(result.copy.services.size).toBe(0);
  });

  it('is cut to what a block can hold', () => {
    const result = checkCopy(written({ heroText: 'Licht '.repeat(200) }), input);
    if (!result.ok) throw new Error(result.problems.join(', '));
    expect(result.copy.heroText.length).toBeLessThanOrEqual(400);
    expect(result.copy.heroText.endsWith('…')).toBe(true);
  });
});

describe('written copy that says more than the site does', () => {
  it('a price, a year or a count the facts do not contain', () => {
    expect(problemsOf({ heroText: 'Shootings ab 99 Euro.' })).toEqual(['number:99']);
    expect(problemsOf({ aboutText: 'Über 20 Jahre Erfahrung und 1.400 Shootings.' })).toEqual([
      'number:1.400',
      'number:20',
    ]);
    expect(
      problemsOf({ services: [{ name: 'Familienshooting', text: 'In 48 Stunden fertig.' }] }),
    ).toEqual(['number:48']);
  });

  it('an award, a rating or being the best', () => {
    expect(problemsOf({ heroHeading: 'Das preisgekrönte Studio' })).toEqual([
      'claim:preisgekrönte',
    ]);
    expect(problemsOf({ heroText: 'Die besten Familienfotos der Stadt, mit Garantie.' })).toEqual([
      'claim:besten',
      'claim:garantie',
    ]);
    expect(problemsOf({ closingText: 'Fünf Sterne bei Google.' })).toEqual(['claim:sterne']);
  });

  it('says the same in English', () => {
    const english: CopyInput = { ...input, language: 'en' };
    const result = checkCopy(
      written({ heroText: 'An award-winning studio, rated best in town by 300 clients.' }),
      english,
    );
    expect(result).toEqual({
      ok: false,
      problems: ['claim:award-winning', 'claim:best', 'claim:rated', 'number:300'],
    });
  });

  it('is not fooled by a word that only contains one: "Bestellung" is not "beste"', () => {
    expect(problemsOf({ closingText: 'Nach der Bestellung kommt die Auswahl.' })).toEqual([]);
  });

  it('may make a claim the site itself makes', () => {
    const proud: CopyInput = { ...input, about: ['Ausgezeichnet mit dem Stadtpreis 2019.'] };
    const result = checkCopy(
      written({ aboutText: 'Ausgezeichnet mit dem Stadtpreis 2019.' }),
      proud,
    );
    expect(result.ok).toBe(true);
  });

  it('must say something at the top of the page', () => {
    expect(problemsOf({ heroHeading: '  ' })).toEqual(['empty']);
  });
});

describe('what the copy is written from', () => {
  const facts: SiteFacts = {
    language: 'de',
    studioName: null,
    place: null,
    about: [],
    services: [
      {
        name: 'Familienshooting',
        summary: '',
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
    phone: null,
  };

  it('carries no price and no contact detail: copy has no business mentioning either', () => {
    const copyInput = copyInputFrom(facts, 'Studio Lichtwerk');
    expect(copyInput).toEqual({
      language: 'de',
      studioName: 'Studio Lichtwerk',
      place: null,
      about: [],
      services: [{ name: 'Familienshooting', summary: '' }],
    });
    expect(JSON.stringify(copyInput)).not.toMatch(/290|29000|hallo@/);
  });
});

describe('the address a studio types', () => {
  it('is completed and tidied', () => {
    expect(tidySourceUrl('lichtwerk.example')).toBe('https://lichtwerk.example/');
    expect(tidySourceUrl('  www.lichtwerk.example/start/?utm=x#top ')).toBe(
      'https://www.lichtwerk.example/start/',
    );
    expect(tidySourceUrl('http://lichtwerk.example')).toBe('http://lichtwerk.example/');
    expect(sourceUrlSchema.parse('Lichtwerk.Example/Preise')).toBe(
      'https://lichtwerk.example/Preise',
    );
  });

  it('is refused when it cannot be a website', () => {
    for (const typed of [
      '',
      'zwei wörter',
      'ftp://lichtwerk.example',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'https://name:secret@lichtwerk.example',
    ]) {
      expect(tidySourceUrl(typed), typed).toBeUndefined();
      expect(sourceUrlSchema.safeParse(typed).success, typed).toBe(false);
    }
    expect(sourceUrlSchema.safeParse(`lichtwerk.example/${'a'.repeat(400)}`).success).toBe(false);
  });
});
