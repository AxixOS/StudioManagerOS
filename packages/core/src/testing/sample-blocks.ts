/**
 * One valid block of every type, for tests of the schemas and of the renderer.
 * Typed as `Record<BlockType, …>`, so a new block type fails to compile here
 * until it has a sample.
 */
import type { Block, BlockOf, BlockType, PageDocument, Prose } from '../site/domain/index.ts';

const prose = (...paragraphs: string[]): Prose => ({
  type: 'doc',
  content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});

export const sampleBlocks: { [Type in BlockType]: BlockOf<Type> } = {
  hero: {
    type: 'hero',
    id: 'top',
    eyebrow: 'Sample studio',
    heading: 'Photographs that feel like you',
    text: 'Calm sessions in natural light.',
    image: { source: 'demo', name: 'dunes-wide', alt: 'Dunes at first light' },
    actions: [
      { label: 'See prices', href: '/prices' },
      { label: 'Write to us', href: 'mailto:hello@sample.example' },
    ],
  },
  'rich-text': {
    type: 'rich-text',
    id: 'about',
    body: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'About us' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'We work ' },
            { type: 'text', text: 'slowly', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' and read ' },
            {
              type: 'text',
              text: 'the light',
              marks: [{ type: 'italic' }, { type: 'link', attrs: { href: '/about#light' } }],
            },
            { type: 'text', text: '.' },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }],
            },
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Two' }] }],
            },
          ],
        },
      ],
    },
  },
  'image-text': {
    type: 'image-text',
    id: 'studio',
    heading: 'A studio by the water',
    body: prose('North light all day.', 'Five minutes from the station.'),
    image: { source: 'demo', name: 'birch-portrait', alt: 'Birch trunks in soft light' },
    imageSide: 'end',
    action: { label: 'Find us', href: 'https://example.com/map' },
  },
  services: {
    type: 'services',
    id: 'services',
    heading: 'What we photograph',
    intro: 'Three kinds of session.',
    items: [
      {
        title: 'Families',
        text: 'At home or outdoors.',
        image: { source: 'demo', name: 'meadow-landscape', alt: 'A meadow in summer' },
        href: '/families',
      },
      { title: 'Portraits', text: 'For work and for you.' },
    ],
  },
  'price-list': {
    type: 'price-list',
    id: 'prices',
    heading: 'Prices',
    intro: 'Every session includes an online gallery.',
    groups: [
      {
        title: 'Sessions',
        items: [
          {
            name: 'Family session',
            description: 'One hour, twenty edited photographs.',
            pricing: { kind: 'fixed', amountMinor: 29000, currency: 'EUR' },
          },
          { name: 'Wedding', pricing: { kind: 'from', amountMinor: 189000, currency: 'EUR' } },
          { name: 'Commercial work', pricing: { kind: 'on-request' } },
        ],
      },
    ],
    note: 'Prices include tax.',
  },
  portfolio: {
    type: 'portfolio',
    id: 'portfolio',
    heading: 'Recent work',
    images: [
      { source: 'demo', name: 'coast-landscape', alt: 'A coastline at dusk' },
      { source: 'demo', name: 'tide-portrait', alt: 'The tide going out' },
      { source: 'demo', name: 'sun-square', alt: 'A low sun over hills' },
    ],
  },
  reviews: {
    type: 'reviews',
    id: 'reviews',
    heading: 'What clients say',
    items: [
      {
        quote: 'We felt at ease from the first minute.',
        author: 'Sample Client (demo)',
        context: 'Family session',
        source: 'google',
        rating: 5,
      },
      { quote: 'Patient and kind.', author: 'Another Client (demo)', source: 'direct' },
    ],
  },
  'trust-facts': {
    type: 'trust-facts',
    id: 'facts',
    items: [
      { value: '12', label: 'years behind the camera' },
      { value: '48 h', label: 'until your preview' },
    ],
  },
  faq: {
    type: 'faq',
    id: 'faq',
    heading: 'Questions',
    items: [
      { question: 'How long is a session?', answer: prose('About an hour.') },
      { question: 'When do we get the photographs?', answer: prose('Within two weeks.') },
    ],
  },
  cta: {
    type: 'cta',
    id: 'book',
    heading: 'Ready when you are',
    text: 'Tell us what you have in mind.',
    action: { label: 'Write to us', href: 'mailto:hello@sample.example' },
    secondaryAction: { label: 'See prices', href: '/prices' },
  },
  video: {
    type: 'video',
    id: 'film',
    heading: 'A look behind the scenes',
    provider: 'youtube',
    videoId: 'aqz-KE-bpKQ',
    title: 'Sample film',
    poster: { source: 'demo', name: 'valley-wide', alt: 'A valley under a wide sky' },
  },
  posts: {
    type: 'posts',
    id: 'journal',
    heading: 'From the journal',
    limit: 3,
  },
  form: {
    type: 'form',
    id: 'write',
    form: 'contact',
    heading: 'Write to us',
    intro: 'Tell us what you have in mind. We answer within two days.',
    asks: 'phone-and-company',
    thanks: 'Thank you. We will be in touch within two days.',
  },
  booking: {
    type: 'booking',
    id: 'booking',
    heading: 'Book a session',
    intro: 'Choose what, then a day and a time. The confirmation follows by email.',
    thanks: 'Thank you. Your booking is made, and the confirmation is on its way.',
  },
  'voucher-shop': {
    type: 'voucher-shop',
    id: 'vouchers',
    heading: 'Give a session',
    intro: 'A voucher for a session or an amount, sent by email as a PDF.',
  },
};

/** Every sample block, hero first, as one page. */
export const samplePage: PageDocument = {
  title: 'Sample page',
  seoTitle: null,
  seoDescription: 'A page with one block of every kind.',
  blocks: Object.values<Block>(sampleBlocks),
};
