/**
 * Harbour Light Studio (demo): an English site in one language, in the
 * editorial layout and the dark palette, so the two demo studios look nothing
 * alike. Every name, price and telephone number here is invented.
 */
import { fixed, from, h, link, onRequest, p, picture, text, ul, type DemoPage } from './build.ts';

const SAMPLE = '(sample picture)';
const MAIL = 'hello@harbour-light.example';

export const harbourLightPages: DemoPage[] = [
  {
    key: 'home',
    locale: 'en',
    path: '/',
    navOrder: null,
    title: 'Home',
    seoTitle: 'Harbour Light Studio (demo) – portraits in sea light',
    seoDescription:
      'An invented portrait studio by the sea. It shows the editorial layout of this platform: photographs edge to edge, type set large.',
    blocks: [
      {
        type: 'hero',
        id: 'top',
        eyebrow: 'Portrait studio on the quay',
        heading: 'Portraits in sea light',
        text: 'Unhurried portraits of people and the places they belong to. Harbour Light is an invented studio: this is what an editorial site looks like here.',
        image: picture('shore-wide', `A wide shore under a calm sky ${SAMPLE}`),
        actions: [
          { label: 'See prices', href: '/prices' },
          { label: 'About the studio', href: '/about' },
        ],
      },
      {
        type: 'portfolio',
        id: 'work',
        heading: 'Recent work',
        images: [
          picture('harbour-landscape', `A harbour at night ${SAMPLE}`),
          picture('dusk-portrait', `Dusk over the water ${SAMPLE}`),
          picture('lake-tall', `A lake under a wide sky ${SAMPLE}`),
          picture('coast-landscape', `A coastline at dusk ${SAMPLE}`),
          picture('tide-portrait', `The tide going out ${SAMPLE}`),
          picture('sun-square', `A low sun over hills ${SAMPLE}`),
        ],
      },
      {
        type: 'services',
        id: 'sessions',
        heading: 'Three ways to work together',
        items: [
          {
            title: 'Portraits',
            text: 'An hour on the quay or in the studio, for you or for two.',
            image: picture('ridge-landscape', `A mountain ridge under a clear sky ${SAMPLE}`),
            href: '/prices',
          },
          {
            title: 'Families',
            text: 'A walk along the shore with everyone, dog included.',
            image: picture('meadow-landscape', `A summer meadow against the light ${SAMPLE}`),
            href: '/prices',
          },
        ],
      },
      {
        type: 'reviews',
        id: 'words',
        heading: 'Kind words',
        items: [
          {
            quote: 'Calm, funny and very good with a shy teenager. The prints are on our wall.',
            author: 'The Okafor family (demo)',
            context: 'Family session',
            source: 'google',
            rating: 5,
          },
          {
            quote: 'I have never liked a photograph of myself before.',
            author: 'Priya S. (demo)',
            context: 'Portrait session',
            source: 'direct',
          },
        ],
      },
      {
        type: 'cta',
        id: 'enquiry',
        heading: 'Come by when the light is right',
        text: 'Tell us who and when. We answer within a day.',
        action: { label: 'Write to us', href: `mailto:${MAIL}` },
        secondaryAction: { label: 'See prices', href: '/prices' },
      },
    ],
  },
  {
    key: 'prices',
    locale: 'en',
    path: '/prices',
    navOrder: 1,
    title: 'Prices',
    seoTitle: null,
    seoDescription: 'What a session at Harbour Light costs. Sample prices of an invented studio.',
    blocks: [
      {
        type: 'price-list',
        id: 'price-list',
        heading: 'Sessions and prices',
        groups: [
          {
            items: [
              {
                name: 'Portrait session',
                description: 'One hour, ten edited photographs.',
                pricing: fixed(22000, 'GBP'),
              },
              {
                name: 'Family session',
                description: 'Ninety minutes outdoors, twenty-five edited photographs.',
                pricing: fixed(34500, 'GBP'),
              },
              { name: 'A day on location', pricing: from(120000, 'GBP') },
              { name: 'Commissions for companies', pricing: onRequest },
            ],
          },
        ],
        note: 'Sample prices of an invented studio.',
      },
      {
        type: 'faq',
        id: 'questions',
        heading: 'Questions',
        items: [
          {
            question: 'What if it rains?',
            answer: text(
              p('Then we wait for the light after the rain, or move the date. Your call.'),
            ),
          },
          {
            question: 'How do we get the photographs?',
            answer: text(
              p('In an online gallery, within two weeks. Prints can be ordered from there.'),
            ),
          },
        ],
      },
    ],
  },
  {
    key: 'about',
    locale: 'en',
    path: '/about',
    navOrder: 2,
    title: 'About',
    seoTitle: null,
    seoDescription: 'Who is behind Harbour Light Studio, an invented studio used as an example.',
    blocks: [
      {
        type: 'image-text',
        id: 'studio',
        heading: 'A boat shed with a north window',
        body: text(
          p(
            'The studio is an old boat shed at the end of the quay. One tall window, one long table, and tea whenever you want it.',
          ),
        ),
        image: picture('birch-portrait', `Birch trunks in soft light ${SAMPLE}`),
        imageSide: 'end',
      },
      {
        type: 'trust-facts',
        id: 'figures',
        items: [
          { value: '2016', label: 'the year we opened' },
          { value: '900+', label: 'sessions' },
        ],
      },
      {
        type: 'rich-text',
        id: 'approach',
        body: text(
          h(2, 'How we work'),
          p('We talk first. A portrait is a conversation that happens to have a camera in it.'),
          ul('No stiff poses', 'No rush', 'No surprises on the invoice'),
        ),
      },
    ],
  },
  {
    key: 'contact',
    locale: 'en',
    path: '/contact',
    navOrder: 3,
    title: 'Contact',
    seoTitle: null,
    seoDescription:
      'How to reach Harbour Light Studio. The address and the number are invented: this is a demo.',
    blocks: [
      {
        type: 'rich-text',
        id: 'reach',
        body: text(
          h(2, 'How to reach us'),
          p(
            'Write to ',
            link(MAIL, `mailto:${MAIL}`),
            ' or call ',
            link('01632 960123', 'tel:+441632960123'),
            '.',
          ),
          p('Harbour Light Studio (demo), 3 Quay Lane, Sampleport'),
          p(
            'The address and the number are invented. Harbour Light does not exist: it is a sample studio of this platform.',
          ),
        ),
      },
      {
        type: 'form',
        id: 'enquiry',
        form: 'contact',
        heading: 'Rather write straight away?',
        intro: 'Tell us what you have in mind: a portrait, a team, a day by the sea.',
        asks: 'phone-and-company',
        thanks: 'Thank you. We read every message and answer within two days.',
      },
    ],
  },
  {
    key: 'book',
    locale: 'en',
    path: '/book',
    navOrder: 5,
    title: 'Book',
    seoTitle: null,
    seoDescription:
      'Book a portrait session with Harbour Light, an invented demo studio: choose a session, a day and a time.',
    blocks: [
      {
        type: 'booking',
        id: 'book',
        heading: 'Book a session',
        intro: 'Choose a session, then a day and a time. The confirmation follows by email.',
        thanks: 'Thank you. Your session is booked, and the confirmation is on its way by email.',
      },
      {
        type: 'voucher-shop',
        id: 'vouchers',
        heading: 'Give a session',
        intro: 'A voucher for a session or an amount, sent by email as a PDF to print or pass on.',
      },
    ],
  },
  {
    key: 'journal',
    locale: 'en',
    path: '/journal',
    navOrder: 4,
    title: 'Journal',
    seoTitle: null,
    seoDescription:
      'Notes from an invented portrait studio by the sea: how we work, and what the light does.',
    blocks: [
      {
        type: 'posts',
        id: 'latest',
        limit: 6,
      },
    ],
  },
  {
    key: 'post-dog',
    locale: 'en',
    kind: 'post',
    path: '/journal/yes-bring-the-dog',
    navOrder: null,
    title: 'Yes, bring the dog',
    seoTitle: null,
    seoDescription: 'Dogs are welcome in the studio. A short note on how a session with one goes.',
    blocks: [
      {
        type: 'rich-text',
        id: 'note',
        body: text(
          p('Dogs are welcome. Most of them are calmer in the studio than their people.'),
          p(
            'Bring a lead, a favourite toy and a few treats. We take the first photographs once the dog has sniffed every corner.',
          ),
        ),
      },
      {
        type: 'image-text',
        id: 'session',
        heading: 'How it goes',
        body: text(p('Ten minutes of play first, then a few quiet frames.')),
        image: picture('coast-landscape', `A coastline at dusk ${SAMPLE}`),
        imageSide: 'end',
      },
    ],
  },
  {
    key: 'post-first-session',
    locale: 'en',
    kind: 'post',
    path: '/journal/your-first-session',
    navOrder: null,
    title: 'Your first session, step by step',
    seoTitle: null,
    seoDescription: null,
    blocks: [
      {
        type: 'rich-text',
        id: 'steps',
        body: text(
          h(2, 'Before'),
          p('We talk on the phone for ten minutes. Nothing to prepare.'),
          h(2, 'On the day'),
          ul('Coffee first', 'About an hour of photographs', 'A first look on the screen'),
          h(2, 'Afterwards'),
          p('Your gallery is ready within two weeks.'),
        ),
      },
    ],
  },
];
