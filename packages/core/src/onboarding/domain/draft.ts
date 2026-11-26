/**
 * Composes a draft site from blocks (ADR 0013: one block format for every
 * public page). Plain code, no model: given the same facts it writes the same
 * pages, and it can only place what it was handed.
 *
 *   - Words come from the copy that passed its guard, or else from the site's
 *     own sentences. Where the site says nothing about a service, the draft
 *     says nothing either: the service stands by its name. The few fixed words ("Preise", "Kontakt") address nobody:
 *     how a studio speaks to its clients is the studio's choice.
 *   - A price appears only if the facts carry one, under the name its own
 *     line gave it and with the words that line added ("pro Stunde"). A
 *     service without a stated price is on the homepage and not in the price
 *     list; nothing says "on request" for the studio, because the studio
 *     never said that either.
 *   - Nothing is said twice: the sentence that opens the page is not repeated
 *     further down.
 *   - A photograph is placed only with its description. One that could not be
 *     described stays in the library.
 */
import { pageDocumentSchema, type PageDocument } from '../../site/domain/document.ts';
import type { Block } from '../../site/domain/blocks.ts';
import type { Image } from '../../site/domain/media.ts';
import type { Prose, RichText } from '../../site/domain/rich-text.ts';
import { flat } from './confirm.ts';
import type { SiteCopy } from './copy.ts';
import type { OfferedService, SiteFacts, SiteLanguage, StatedPrice } from './facts.ts';

export interface DraftPicture {
  /** The name a block uses for a photograph in the library. */
  ref: string;
  alt: string;
  width: number;
  height: number;
}

export interface DraftRating {
  /** Out of five, to one decimal. */
  value: number;
  count: number;
}

export interface DraftInput {
  facts: SiteFacts;
  /** `null`: no copy passed its guard, and the site's own sentences are used. */
  copy: SiteCopy | null;
  /** The studio's name in the product, for a site that does not state its own. */
  studioName: string;
  pictures: readonly DraftPicture[];
  rating: DraftRating | null;
}

export interface DraftPage {
  key: 'home' | 'prices' | 'contact';
  path: string;
  locale: SiteLanguage;
  /** Its place in the menu, or `null` for the homepage, which the site's name leads to. */
  navOrder: number | null;
  document: PageDocument;
}

const WORDS = {
  de: {
    home: 'Startseite',
    services: 'Leistungen',
    about: 'Über das Studio',
    portfolio: 'Portfolio',
    prices: 'Preise',
    priceList: 'Preisliste',
    pricesPath: '/preise',
    seePrices: 'Preise ansehen',
    contact: 'Kontakt',
    contactPath: '/kontakt',
    email: 'E-Mail',
    phone: 'Telefon',
    write: 'E-Mail schreiben',
    stars: 'Sterne bei Google',
    reviews: 'Bewertungen bei Google',
  },
  en: {
    home: 'Home',
    services: 'Services',
    about: 'About the studio',
    portfolio: 'Portfolio',
    prices: 'Prices',
    priceList: 'Price list',
    pricesPath: '/prices',
    seePrices: 'See prices',
    contact: 'Contact',
    contactPath: '/contact',
    email: 'Email',
    phone: 'Telephone',
    write: 'Write an email',
    stars: 'stars on Google',
    reviews: 'reviews on Google',
  },
} as const;

const clip = (text: string, max: number): string => {
  const tidy = text.replace(/\s+/g, ' ').trim();
  return tidy.length <= max ? tidy : `${tidy.slice(0, max - 1).trimEnd()}…`;
};

const span = (text: string, href?: string) =>
  href === undefined
    ? { type: 'text' as const, text }
    : { type: 'text' as const, text, marks: [{ type: 'link' as const, attrs: { href } }] };

const paragraphs = (texts: readonly string[]): Prose => ({
  type: 'doc',
  content: texts.map((text) => ({
    type: 'paragraph' as const,
    content: [span(clip(text, 2000))],
  })),
});

const picture = ({ ref, alt }: DraftPicture): Image => ({ source: 'library', ref, alt });

/** Whether a photograph's description speaks of the same thing as a service's name. */
function shows(candidate: DraftPicture, serviceName: string): boolean {
  const alt = flat(candidate.alt);
  return flat(serviceName)
    .split(/[^\p{L}]+/u)
    .some((word) => word.length >= 5 && alt.includes(word.slice(0, 5)));
}

export function draftSite(input: DraftInput): DraftPage[] {
  const { facts, copy, rating } = input;
  const words = WORDS[facts.language];
  const name = clip(facts.studioName ?? input.studioName, 70);
  const priced = facts.services.filter((service) => service.prices.length > 0);
  const hasContact = facts.email !== null || facts.phone !== null || facts.place !== null;

  // Each photograph is used once: the widest opens the page, one goes to the
  // text about the studio, any that plainly shows a service goes to it, the rest are the portfolio.
  const left = [...input.pictures];
  const take = (wanted: (candidate: DraftPicture) => boolean): DraftPicture | undefined => {
    const index = left.findIndex(wanted);
    return index === -1 ? undefined : left.splice(index, 1)[0];
  };
  const wide = (candidate: DraftPicture): boolean => candidate.width >= candidate.height;
  const opening = take(wide);
  // A row of cards where one has a photograph and its neighbours have none looks broken.
  // So the services get photographs only if every one of them gets its own.
  const serviceImages = new Map<string, DraftPicture>();
  for (const service of facts.services) {
    const match = left.find(
      (candidate) =>
        wide(candidate) &&
        shows(candidate, service.name) &&
        ![...serviceImages.values()].includes(candidate),
    );
    if (match !== undefined) serviceImages.set(service.name, match);
  }
  if (serviceImages.size < facts.services.length) serviceImages.clear();
  for (const used of serviceImages.values()) left.splice(left.indexOf(used), 1);

  const firstWords =
    copy?.heroText ?? facts.about[0] ?? facts.services.map((service) => service.name).join(' · ');
  // What already opens the page is not said again as the text about the studio.
  const aboutTexts = (
    copy?.about === null || copy === null ? facts.about : [copy.about.text]
  ).filter((text) => !flat(firstWords).includes(flat(text)));
  const aboutImage = aboutTexts.length > 0 ? take(wide) : undefined;

  const home: Block[] = [];
  home.push({
    type: 'hero',
    id: 'start',
    ...(facts.place === null ? {} : { eyebrow: clip(facts.place, 60) }),
    heading: clip(copy?.heroHeading ?? name, 120),
    ...(firstWords === '' ? {} : { text: clip(firstWords, 400) }),
    ...(opening === undefined ? {} : { image: picture(opening) }),
    actions: [
      ...(priced.length > 0 ? [{ label: words.seePrices, href: words.pricesPath }] : []),
      ...(hasContact ? [{ label: words.contact, href: words.contactPath }] : []),
    ],
  });

  if (rating !== null) {
    const stars = rating.value.toFixed(1);
    home.push({
      type: 'trust-facts',
      id: 'google',
      items: [
        { value: facts.language === 'de' ? stars.replace('.', ',') : stars, label: words.stars },
        { value: String(rating.count), label: words.reviews },
      ],
    });
  }

  if (facts.services.length > 0) {
    home.push({
      type: 'services',
      id: facts.language === 'de' ? 'leistungen' : 'services',
      heading: clip(copy?.servicesHeading ?? words.services, 120),
      items: facts.services.map((service) => {
        const image = serviceImages.get(service.name);
        // What the site says about it, or nothing. No sentence is made up for a service.
        const said = clip(copy?.services.get(service.name) ?? service.summary, 400);
        return {
          title: service.name,
          ...(said === '' ? {} : { text: said }),
          ...(image === undefined ? {} : { image: picture(image) }),
        };
      }),
    });
  }

  if (aboutTexts.length > 0) {
    const heading = clip((copy?.about?.heading ?? '') || words.about, 120);
    if (aboutImage === undefined) {
      const body: RichText = {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [span(heading)] },
          ...paragraphs(aboutTexts).content,
        ],
      };
      home.push({ type: 'rich-text', id: 'studio', body });
    } else {
      home.push({
        type: 'image-text',
        id: 'studio',
        heading,
        body: paragraphs(aboutTexts),
        image: picture(aboutImage),
        imageSide: 'end',
      });
    }
  }

  // One photograph alone is not a gallery. Two are.
  if (left.length >= 2) {
    home.push({
      type: 'portfolio',
      id: 'portfolio',
      heading: words.portfolio,
      images: left.slice(0, 24).map(picture),
    });
  }

  if (hasContact) {
    home.push({
      type: 'cta',
      id: facts.language === 'de' ? 'anfrage' : 'enquiry',
      heading: clip((copy?.closing.heading ?? '') || words.contact, 120),
      ...(copy?.closing.text == null ? {} : { text: copy.closing.text }),
      action:
        facts.email === null
          ? { label: words.contact, href: words.contactPath }
          : { label: words.write, href: `mailto:${facts.email}` },
    });
  }

  const pages: DraftPage[] = [
    {
      key: 'home',
      path: '/',
      locale: facts.language,
      navOrder: null,
      document: {
        title: words.home,
        seoTitle: name,
        seoDescription: copy === null ? null : clip(copy.searchDescription, 200) || null,
        blocks: home,
      },
    },
  ];

  if (priced.length > 0) {
    // A price whose own line names the service stands in one list with the others like it.
    // A price that is called something else ("Mini", "pro Stunde") stands under its service.
    const row = ({ label, kind, amountMinor, currency, note }: StatedPrice) => ({
      name: label,
      ...(note === null ? {} : { description: note }),
      pricing: { kind, amountMinor, currency },
    });
    const namesIt = (service: OfferedService, price: StatedPrice): boolean =>
      flat(price.label).includes(flat(service.name));
    const together = priced.flatMap((service) =>
      service.prices.filter((price) => namesIt(service, price)).map(row),
    );
    const groups: { title?: string; items: ReturnType<typeof row>[] }[] = [];
    while (together.length > 0) groups.push({ items: together.splice(0, 30) });
    for (const service of priced) {
      const items = service.prices.filter((price) => !namesIt(service, price)).map(row);
      if (items.length > 0) groups.push({ title: service.name, items });
    }
    pages.push({
      key: 'prices',
      path: words.pricesPath,
      locale: facts.language,
      navOrder: 1,
      document: {
        title: words.prices,
        seoTitle: null,
        seoDescription: null,
        blocks: [
          {
            type: 'price-list',
            id: facts.language === 'de' ? 'preisliste' : 'price-list',
            // The page is called "Preise" already; the list under it is not called the same again.
            heading: words.priceList,
            groups: groups.slice(0, 10),
          },
        ],
      },
    });
  }

  if (hasContact) {
    const lines: RichText['content'] = [
      { type: 'heading', attrs: { level: 2 }, content: [span(name)] },
    ];
    if (facts.place !== null) lines.push({ type: 'paragraph', content: [span(facts.place)] });
    if (facts.email !== null) {
      lines.push({
        type: 'paragraph',
        content: [span(`${words.email}: `), span(facts.email, `mailto:${facts.email}`)],
      });
    }
    if (facts.phone !== null) {
      lines.push({
        type: 'paragraph',
        content: [
          span(`${words.phone}: `),
          span(facts.phone, `tel:${facts.phone.replace(/[^\d+]/g, '')}`),
        ],
      });
    }
    pages.push({
      key: 'contact',
      path: words.contactPath,
      locale: facts.language,
      navOrder: 2,
      document: {
        title: words.contact,
        seoTitle: null,
        seoDescription: null,
        blocks: [
          {
            type: 'rich-text',
            id: facts.language === 'de' ? 'kontakt' : 'contact',
            body: { type: 'doc', content: lines },
          },
        ],
      },
    });
  }

  // The composer writes for the one renderer. If it ever builds something the
  // vocabulary does not allow, that is a fault here, found here.
  return pages.map((page) => ({ ...page, document: pageDocumentSchema.parse(page.document) }));
}
