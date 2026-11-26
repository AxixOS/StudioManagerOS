/**
 * The composer: confirmed facts in, pages of blocks out. It can only place
 * what it was handed, and what it builds is valid for the one renderer.
 */
import { describe, expect, it } from 'vitest';
import type { Block, BlockOf } from '../../site/domain/blocks.ts';
import type { SiteCopy } from './copy.ts';
import { draftSite, type DraftInput, type DraftPicture } from './draft.ts';
import type { SiteFacts } from './facts.ts';

const facts: SiteFacts = {
  language: 'de',
  studioName: 'Lichtwerk Fotostudio',
  place: 'Beispielstadt',
  about: [
    'Unser Studio liegt im Dachgeschoss einer alten Druckerei.',
    'Wir sind zu zweit und nehmen uns Zeit.',
  ],
  services: [
    {
      name: 'Familienshooting',
      summary: 'Eine Stunde im Studio oder im Park.',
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
    {
      name: 'Neugeborenen-Shooting',
      summary: '',
      prices: [
        {
          label: 'Neugeborenen-Shooting',
          kind: 'from',
          amountMinor: 34000,
          currency: 'EUR',
          note: null,
        },
      ],
    },
    { name: 'Business-Porträt', summary: 'Porträts für Website und Bewerbung.', prices: [] },
  ],
  email: 'hallo@lichtwerk.example',
  phone: '+49 30 23125 441',
};

const photo = (index: number, alt: string, portrait = false): DraftPicture => ({
  ref: index.toString(16).padStart(32, '0'),
  alt,
  width: portrait ? 2000 : 3000,
  height: portrait ? 3000 : 2000,
});

const pictures: DraftPicture[] = [
  photo(1, 'Eine Mutter mit zwei Kindern', true),
  photo(2, 'Fünf Kinder springen im Studio'),
  photo(3, 'Familie auf einer Wiese'),
  photo(4, 'Ein Baby schläft'),
  photo(5, 'Porträt einer Frau mit Brille', true),
  photo(6, 'Zwei Schwestern lachen'),
  photo(7, 'Großeltern mit Enkelin'),
];

const input = (change: Partial<DraftInput> = {}): DraftInput => ({
  facts,
  copy: null,
  studioName: 'Studio Lichtwerk',
  pictures,
  rating: null,
  ...change,
});

const page = (pages: ReturnType<typeof draftSite>, key: string) => {
  const found = pages.find((entry) => entry.key === key);
  if (found === undefined) throw new Error(`No ${key} page.`);
  return found;
};
const block = <Type extends Block['type']>(blocks: Block[], type: Type): BlockOf<Type> => {
  const found = blocks.find((entry) => entry.type === type);
  if (found === undefined) throw new Error(`No ${type} block.`);
  return found as BlockOf<Type>;
};
const everything = (pages: ReturnType<typeof draftSite>): string => JSON.stringify(pages);

describe('a draft from what the site says', () => {
  const pages = draftSite(input());

  it('is a homepage, a price list and a contact page, in the site’s language', () => {
    expect(pages.map(({ key, path, locale, navOrder }) => [key, path, locale, navOrder])).toEqual([
      ['home', '/', 'de', null],
      ['prices', '/preise', 'de', 1],
      ['contact', '/kontakt', 'de', 2],
    ]);
    expect(page(pages, 'home').document).toMatchObject({
      title: 'Startseite',
      seoTitle: 'Lichtwerk Fotostudio',
    });
  });

  it('opens with the studio’s name and its own first sentence, and leads to prices and contact', () => {
    const hero = block(page(pages, 'home').document.blocks, 'hero');
    expect(hero).toMatchObject({
      heading: 'Lichtwerk Fotostudio',
      eyebrow: 'Beispielstadt',
      text: 'Unser Studio liegt im Dachgeschoss einer alten Druckerei.',
      actions: [
        { label: 'Preise ansehen', href: '/preise' },
        { label: 'Kontakt', href: '/kontakt' },
      ],
    });
    // The first wide photograph opens the page.
    expect(hero.image).toEqual({
      source: 'library',
      ref: pictures[1]?.ref,
      alt: 'Fünf Kinder springen im Studio',
    });
  });

  it('shows every service, with the site’s words, or by its name alone where the site gave none', () => {
    const services = block(page(pages, 'home').document.blocks, 'services');
    expect(services.items.map((item) => [item.title, item.text])).toEqual([
      ['Familienshooting', 'Eine Stunde im Studio oder im Park.'],
      ['Neugeborenen-Shooting', undefined],
      ['Business-Porträt', 'Porträts für Website und Bewerbung.'],
    ]);
    // One photograph speaks of a family, none of a newborn or a portrait: a row with one
    // picture and two gaps looks broken, so no service gets one.
    expect(services.items.map((item) => item.image)).toEqual([undefined, undefined, undefined]);
  });

  it('gives the services photographs when every one of them has its own', () => {
    const all = draftSite(
      input({
        pictures: [
          ...pictures,
          photo(8, 'Ein Neugeborenes auf einer Decke'),
          photo(9, 'Business-Porträt eines Architekten'),
        ],
      }),
    );
    const services = block(page(all, 'home').document.blocks, 'services');
    expect(services.items.map((item) => item.image?.alt)).toEqual([
      'Familie auf einer Wiese',
      'Ein Neugeborenes auf einer Decke',
      'Business-Porträt eines Architekten',
    ]);
  });

  it('does not say twice what opens the page', () => {
    const about = block(page(pages, 'home').document.blocks, 'image-text');
    expect(JSON.stringify(about.body)).toContain('Wir sind zu zweit und nehmen uns Zeit.');
    expect(JSON.stringify(about.body)).not.toContain('Dachgeschoss');
    // With one sentence about the studio, that sentence opens the page and there is no second place for it.
    const short = draftSite(input({ facts: { ...facts, about: facts.about.slice(0, 1) } }));
    expect(page(short, 'home').document.blocks.map((entry) => entry.type)).toEqual([
      'hero',
      'services',
      'portfolio',
      'cta',
    ]);
  });

  it('lists exactly the prices the facts carry, and nothing for a service without one', () => {
    const list = block(page(pages, 'prices').document.blocks, 'price-list');
    // Each price's own line names its service, so they stand in one list, each said once.
    expect(list.groups).toEqual([
      {
        items: [
          {
            name: 'Familienshooting',
            pricing: { kind: 'fixed', amountMinor: 29000, currency: 'EUR' },
          },
          {
            name: 'Neugeborenen-Shooting',
            pricing: { kind: 'from', amountMinor: 34000, currency: 'EUR' },
          },
        ],
      },
    ]);
    // Business-Porträt has no stated price: it is not in the list, and nobody says "on request" for the studio.
    expect(everything(pages)).not.toContain('on-request');
    const amounts = everything(pages).match(/"amountMinor":\d+/g);
    expect(amounts).toEqual(['"amountMinor":29000', '"amountMinor":34000']);
  });

  it('puts a price that its line calls something else under its service, with what the line adds', () => {
    const wedding = {
      name: 'Hochzeit',
      summary: '',
      prices: [
        {
          label: 'Reportage',
          kind: 'from' as const,
          amountMinor: 190000,
          currency: 'EUR' as const,
          note: 'pro Tag',
        },
        {
          label: 'Hochzeit im kleinen Kreis',
          kind: 'fixed' as const,
          amountMinor: 90000,
          currency: 'EUR' as const,
          note: null,
        },
      ],
    };
    const more = draftSite(input({ facts: { ...facts, services: [...facts.services, wedding] } }));
    const list = block(page(more, 'prices').document.blocks, 'price-list');
    expect(list.groups.map((group) => [group.title, group.items.map((item) => item.name)])).toEqual(
      [
        [undefined, ['Familienshooting', 'Neugeborenen-Shooting', 'Hochzeit im kleinen Kreis']],
        ['Hochzeit', ['Reportage']],
      ],
    );
    expect(list.groups[1]?.items[0]).toEqual({
      name: 'Reportage',
      description: 'pro Tag',
      pricing: { kind: 'from', amountMinor: 190000, currency: 'EUR' },
    });
  });

  it('uses each photograph once, and only with its description', () => {
    const refs = [...everything(pages).matchAll(/"ref":"([0-9a-f]{32})"/g)].map(([, ref]) => ref);
    expect(new Set(refs).size).toBe(refs.length);
    expect(refs).toHaveLength(pictures.length);
    // The first wide one opens the page, the next stands by the text about the studio.
    expect(block(page(pages, 'home').document.blocks, 'image-text').image.alt).toBe(
      'Familie auf einer Wiese',
    );
    const gallery = block(page(pages, 'home').document.blocks, 'portfolio');
    expect(gallery.images.map((image) => image.alt)).toEqual([
      'Eine Mutter mit zwei Kindern',
      'Ein Baby schläft',
      'Porträt einer Frau mit Brille',
      'Zwei Schwestern lachen',
      'Großeltern mit Enkelin',
    ]);
  });

  it('gives the contact page the address and the number the site states, as links', () => {
    const contact = block(page(pages, 'contact').document.blocks, 'rich-text');
    const text = JSON.stringify(contact.body);
    expect(text).toContain('mailto:hallo@lichtwerk.example');
    expect(text).toContain('tel:+493023125441');
    expect(text).toContain('Beispielstadt');
    const closing = block(page(pages, 'home').document.blocks, 'cta');
    expect(closing.action).toEqual({
      label: 'E-Mail schreiben',
      href: 'mailto:hallo@lichtwerk.example',
    });
  });
});

describe('a draft with copy that passed its guard', () => {
  const copy: SiteCopy = {
    heroHeading: 'Familienfotos mit Ruhe',
    heroText: 'Bilder ohne Eile, im Dachgeschoss einer alten Druckerei.',
    servicesHeading: 'Was Lichtwerk fotografiert',
    services: new Map([['Familienshooting', 'Im Studio oder im Park, mit Zeit für alle.']]),
    about: { heading: 'Das Studio', text: 'Viel Licht unter dem Dach.' },
    closing: { heading: 'Lust auf Bilder?', text: 'Eine Nachricht genügt.' },
    searchDescription: 'Lichtwerk Fotostudio in Beispielstadt.',
  };
  const pages = draftSite(input({ copy }));
  const home = page(pages, 'home').document;

  it('uses the written words where there are some, and the site’s own where there are none', () => {
    expect(block(home.blocks, 'hero')).toMatchObject({
      heading: 'Familienfotos mit Ruhe',
      text: 'Bilder ohne Eile, im Dachgeschoss einer alten Druckerei.',
    });
    const services = block(home.blocks, 'services');
    expect(services.heading).toBe('Was Lichtwerk fotografiert');
    expect(services.items.map((item) => item.text)).toEqual([
      'Im Studio oder im Park, mit Zeit für alle.',
      undefined,
      'Porträts für Website und Bewerbung.',
    ]);
    expect(block(home.blocks, 'image-text')).toMatchObject({ heading: 'Das Studio' });
    expect(block(home.blocks, 'cta')).toMatchObject({
      heading: 'Lust auf Bilder?',
      text: 'Eine Nachricht genügt.',
    });
    expect(home.seoDescription).toBe('Lichtwerk Fotostudio in Beispielstadt.');
  });

  it('never lets copy touch a price', () => {
    expect(page(pages, 'prices').document).toEqual(page(draftSite(input()), 'prices').document);
  });
});

describe('a draft from very little', () => {
  const bare: SiteFacts = {
    language: 'en',
    studioName: null,
    place: null,
    about: [],
    services: [{ name: 'Portraits', summary: '', prices: [] }],
    email: null,
    phone: null,
  };

  it('is one honest page: no price list, no contact page, no button that leads nowhere', () => {
    const pages = draftSite(input({ facts: bare, pictures: [] }));
    expect(pages.map((entry) => entry.key)).toEqual(['home']);
    const home = page(pages, 'home').document;
    expect(home.blocks.map((entry) => entry.type)).toEqual(['hero', 'services']);
    expect(block(home.blocks, 'hero')).toMatchObject({
      heading: 'Studio Lichtwerk',
      text: 'Portraits',
      actions: [],
    });
    expect(home.title).toBe('Home');
  });

  it('shows a Google rating only when it was handed one, in the site’s way of writing numbers', () => {
    const none = draftSite(input());
    expect(everything(none)).not.toContain('Google');

    const rated = draftSite(input({ rating: { value: 4.8, count: 120 } }));
    expect(block(page(rated, 'home').document.blocks, 'trust-facts').items).toEqual([
      { value: '4,8', label: 'Sterne bei Google' },
      { value: '120', label: 'Bewertungen bei Google' },
    ]);
    const english = draftSite(
      input({ facts: { ...facts, language: 'en' }, rating: { value: 5, count: 3 } }),
    );
    expect(block(page(english, 'home').document.blocks, 'trust-facts').items[0]).toEqual({
      value: '5.0',
      label: 'stars on Google',
    });
    expect(english.map((entry) => entry.path)).toEqual(['/', '/prices', '/contact']);
  });

  it('writes the text about the studio without a picture when none is left for it', () => {
    const pages = draftSite(input({ pictures: [pictures[1] as DraftPicture] }));
    const home = page(pages, 'home').document;
    expect(home.blocks.map((entry) => entry.type)).toEqual([
      'hero',
      'services',
      'rich-text',
      'cta',
    ]);
  });
});
