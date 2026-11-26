/**
 * The guard and other people's words. A client's review is on the studio's
 * page, word for word, and it is about the studio. It is still not the studio
 * speaking: not its own sentence, not the name of something it offers.
 */
import { describe, expect, it } from 'vitest';
import { confirm } from './confirm.ts';
import type { Extraction, ReadPage } from './facts.ts';

const pages: ReadPage[] = [
  {
    url: 'https://lichtwerk.example/',
    title: 'Lichtwerk Fotostudio',
    text: [
      '# Lichtwerk Fotostudio',
      'Wir fotografieren Familien mitten in Beispielstadt.',
      '## Familienshooting',
      'Eine Stunde im Studio oder im Park.',
      // A press quote the reader marked, a remark in quotation marks, and a name under a heading.
      '> Wir waren begeistert von den Bildern und kommen wieder.',
      '„Das beste Studio der Stadt“, schreibt die Beispielstädter Zeitung.',
      '## Erika Mustermann',
      'Sehr professionell und freundlich.',
    ].join('\n'),
  },
];

const answer = (change: Partial<Extraction>): Extraction => ({
  language: 'de',
  studioName: 'Lichtwerk Fotostudio',
  place: null,
  about: [],
  services: [],
  email: null,
  phone: null,
  ...change,
});

describe('what somebody else says on the studio’s page', () => {
  it('is not taken for a sentence of the studio: a line in a quotation', () => {
    const { facts } = confirm(
      answer({
        about: [
          'Wir waren begeistert von den Bildern und kommen wieder.',
          'Wir fotografieren Familien mitten in Beispielstadt.',
        ],
      }),
      pages,
    );
    expect(facts.about).toEqual(['Wir fotografieren Familien mitten in Beispielstadt.']);
  });

  it('is not taken for a sentence of the studio: words inside quotation marks', () => {
    const { facts } = confirm(answer({ about: ['Das beste Studio der Stadt'] }), pages);
    expect(facts.about).toEqual([]);
    // Copied with its quotation marks, it is a quotation by its own account.
    expect(confirm(answer({ about: ['„Das beste Studio der Stadt“'] }), pages).facts.about).toEqual(
      [],
    );
  });

  it('is not taken for what a service is like', () => {
    const { facts } = confirm(
      answer({
        services: [
          {
            name: 'Familienshooting',
            summary: [
              'Wir waren begeistert von den Bildern und kommen wieder.',
              'Eine Stunde im Studio oder im Park.',
            ],
            prices: [],
          },
        ],
      }),
      pages,
    );
    expect(facts.services[0]?.summary).toBe('Eine Stunde im Studio oder im Park.');
  });

  it('keeps the studio’s own words that stand outside the marks on the same line', () => {
    // "schreibt die Beispielstädter Zeitung" is the studio speaking, after the quotation closed.
    const { facts } = confirm(answer({ about: ['schreibt die Beispielstädter Zeitung.'] }), pages);
    expect(facts.about).toEqual(['schreibt die Beispielstädter Zeitung.']);
  });

  it('cannot stop a name that stands under a heading of its own: that is the reader’s work', () => {
    // The guard holds an answer against the text it is given. A reviewer's name as a heading,
    // with nothing that marks it, looks like any heading. So the reader takes reviews out
    // before the text is kept (`not-the-studio.ts` in the jobs app), and a model never sees them.
    const { facts } = confirm(
      answer({ services: [{ name: 'Erika Mustermann', summary: [], prices: [] }] }),
      pages,
    );
    expect(facts.services.map((service) => service.name)).toEqual(['Erika Mustermann']);
  });
});
