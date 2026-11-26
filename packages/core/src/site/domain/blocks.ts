/**
 * The block vocabulary: every kind of section a public page can be made of
 * (ADR 0013). A page is a list of these and nothing else, so the homepage, a
 * landing page and a blog post all go through the same renderer.
 *
 * These schemas are the one definition of a block's content. Commands validate
 * with them, the renderer in `packages/site-blocks` reads the types, and later
 * the editor and the AI drafts use them too. Unknown keys are refused.
 */
import { z } from 'zod';
import { currencySchema } from '../../studios/domain/settings.ts';
import { hrefSchema } from './link.ts';
import { imageSchema, type Image } from './media.ts';
import { proseSchema, richTextSchema } from './rich-text.ts';

/** Unique within its page. Also the block's anchor: a link to `#prices` scrolls to the block `prices`. */
const id = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'block_id_invalid');
const heading = z.string().trim().min(1).max(120);
const sentence = z.string().trim().min(1).max(400);
const label = z.string().trim().min(1).max(40);

const action = z.strictObject({ label, href: hrefSchema });

/** The opening of a page. Its heading is the page's one top-level heading. */
const hero = z.strictObject({
  type: z.literal('hero'),
  id,
  eyebrow: z.string().trim().min(1).max(60).optional(),
  heading,
  text: sentence.optional(),
  image: imageSchema.optional(),
  actions: z.array(action).max(2),
});

const richText = z.strictObject({
  type: z.literal('rich-text'),
  id,
  body: richTextSchema,
});

const imageText = z.strictObject({
  type: z.literal('image-text'),
  id,
  heading,
  body: proseSchema,
  image: imageSchema,
  /** Which side the picture is on where there is room for two columns. */
  imageSide: z.enum(['start', 'end']),
  action: action.optional(),
});

const services = z.strictObject({
  type: z.literal('services'),
  id,
  heading,
  intro: sentence.optional(),
  items: z
    .array(
      z.strictObject({
        title: heading,
        // A service may be named and nothing more: no sentence is made up for it.
        text: sentence.optional(),
        image: imageSchema.optional(),
        href: hrefSchema.optional(),
      }),
    )
    .min(1)
    .max(12),
});

/**
 * Money is whole minor units plus a currency, never a decimal (non-negotiable 6).
 * A row without a stated price says so; nothing fills the gap with a guess.
 */
const pricing = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('fixed'),
    amountMinor: z.int().min(0).max(100_000_000),
    currency: currencySchema,
  }),
  z.strictObject({
    kind: z.literal('from'),
    amountMinor: z.int().min(0).max(100_000_000),
    currency: currencySchema,
  }),
  z.strictObject({ kind: z.literal('on-request') }),
]);

const priceList = z.strictObject({
  type: z.literal('price-list'),
  id,
  heading,
  intro: sentence.optional(),
  groups: z
    .array(
      z.strictObject({
        title: heading.optional(),
        items: z
          .array(
            z.strictObject({
              name: heading,
              description: sentence.optional(),
              pricing,
            }),
          )
          .min(1)
          .max(30),
      }),
    )
    .min(1)
    .max(10),
  note: sentence.optional(),
});

/** The most photographs one gallery holds. */
export const MAX_GALLERY_PICTURES = 60;

/** Photographs in columns, each at its own aspect ratio. */
const portfolio = z.strictObject({
  type: z.literal('portfolio'),
  id,
  heading: heading.optional(),
  intro: sentence.optional(),
  images: z.array(imageSchema).min(1).max(MAX_GALLERY_PICTURES),
});

/**
 * What clients said. Every review names who said it and where it came from, and
 * a review without a rating shows no stars: the old system showed five.
 */
const reviews = z.strictObject({
  type: z.literal('reviews'),
  id,
  heading,
  items: z
    .array(
      z.strictObject({
        quote: z.string().trim().min(1).max(600),
        author: z.string().trim().min(1).max(80),
        context: z.string().trim().min(1).max(80).optional(),
        source: z.enum(['google', 'direct']),
        rating: z.int().min(1).max(5).optional(),
      }),
    )
    .min(1)
    .max(12),
});

/** A few facts the studio states about itself, as a figure and what it counts. */
const trustFacts = z.strictObject({
  type: z.literal('trust-facts'),
  id,
  heading: heading.optional(),
  items: z
    .array(
      z.strictObject({
        value: z.string().trim().min(1).max(16),
        label: z.string().trim().min(1).max(60),
      }),
    )
    .min(2)
    .max(4),
});

const faq = z.strictObject({
  type: z.literal('faq'),
  id,
  heading,
  items: z
    .array(z.strictObject({ question: z.string().trim().min(1).max(200), answer: proseSchema }))
    .min(1)
    .max(30),
});

/** A call to action. With dates it is seasonal: shown from one day to another, in the studio's time zone. */
const cta = z
  .strictObject({
    type: z.literal('cta'),
    id,
    heading,
    text: sentence.optional(),
    action,
    secondaryAction: action.optional(),
    showFrom: z.iso.date().optional(),
    showUntil: z.iso.date().optional(),
  })
  .refine(
    (block) =>
      block.showFrom === undefined ||
      block.showUntil === undefined ||
      block.showFrom <= block.showUntil,
    { message: 'window_ends_before_it_starts', path: ['showUntil'] },
  );

const VIDEO_ID = { youtube: /^[A-Za-z0-9_-]{11}$/, vimeo: /^[0-9]{6,12}$/ } as const;

/** A video hosted elsewhere. Nothing is loaded from the host until the visitor presses play. */
const video = z
  .strictObject({
    type: z.literal('video'),
    id,
    heading: heading.optional(),
    provider: z.enum(['youtube', 'vimeo']),
    videoId: z.string().max(20),
    /** Names the video for the play button and the player. */
    title: heading,
    poster: imageSchema,
  })
  .refine((block) => VIDEO_ID[block.provider].test(block.videoId), {
    message: 'video_id_invalid',
    path: ['videoId'],
  });

/** How many posts a list may show. A few fixed counts, so a list always fills its rows. */
export const POST_LIST_SIZES = [3, 6, 12, 24] as const;

/**
 * The site's newest blog posts, in its language, newest first: a blog's front page,
 * or a few posts on the homepage. Its content is not typed: it is the posts that
 * are public, read when the page is drawn.
 */
const posts = z.strictObject({
  type: z.literal('posts'),
  id,
  heading: heading.optional(),
  limit: z.union(POST_LIST_SIZES.map((size) => z.literal(size))),
});

/** What a form asks for besides a name, an address and a message. */
export const FORM_ASKS = ['nothing-more', 'phone', 'phone-and-company'] as const;

/**
 * A form a visitor hands in (ADR 0045): an enquiry, or a place on the waiting
 * list with the day the visitor would like. The words of the fields are the
 * site's own; what the form is for and the thank-you are the studio's.
 */
const form = z.strictObject({
  type: z.literal('form'),
  id,
  form: z.enum(['contact', 'waiting-list']),
  heading,
  intro: sentence.optional(),
  asks: z.enum(FORM_ASKS),
  /** What a visitor reads once the form is sent. */
  thanks: sentence,
});

/**
 * Booking a time (ADR 0047): what the studio offers to be booked, its free days
 * and times, and a form. Its content is not typed: it is the booking types and
 * the free times as they are when the page is drawn.
 */
const booking = z.strictObject({
  type: z.literal('booking'),
  id,
  heading,
  intro: sentence.optional(),
  /** What a visitor reads once the booking is made. */
  thanks: sentence,
});

/**
 * The voucher shop (ADR 0052): the studio's voucher products on sale, and the
 * form to buy one. Like booking, its content is not typed here: it is the
 * products as they are when the page is drawn.
 */
const voucherShop = z.strictObject({
  type: z.literal('voucher-shop'),
  id,
  heading,
  intro: sentence.optional(),
});

export const blockSchema = z.discriminatedUnion('type', [
  hero,
  richText,
  imageText,
  services,
  priceList,
  portfolio,
  reviews,
  trustFacts,
  faq,
  cta,
  video,
  posts,
  form,
  booking,
  voucherShop,
]);

export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block['type'];
export type BlockOf<Type extends BlockType> = Extract<Block, { type: Type }>;
export type Action = z.infer<typeof action>;
export type Pricing = z.infer<typeof pricing>;

/**
 * Every picture a block shows. A block type that is added without an answer
 * here does not compile, so no picture can be on a page without being counted.
 */
export function imagesOf(block: Block): Image[] {
  switch (block.type) {
    case 'hero':
      return block.image === undefined ? [] : [block.image];
    case 'image-text':
      return [block.image];
    case 'services':
      return block.items.flatMap((item) => (item.image === undefined ? [] : [item.image]));
    case 'portfolio':
      return block.images;
    case 'video':
      return [block.poster];
    case 'rich-text':
    case 'price-list':
    case 'reviews':
    case 'trust-facts':
    case 'faq':
    case 'cta':
    case 'form':
    case 'booking':
    case 'voucher-shop':
    case 'posts':
      // A list of posts shows what other pages show: their pictures are counted under those pages.
      return [];
  }
}

/** The uploaded pictures a list of blocks shows, each named once. */
export function libraryRefsOf(blocks: readonly Block[]): string[] {
  const refs = new Set<string>();
  for (const block of blocks) {
    for (const image of imagesOf(block)) {
      if (image.source === 'library') refs.add(image.ref);
    }
  }
  return [...refs];
}

export const BLOCK_TYPES = [
  'hero',
  'rich-text',
  'image-text',
  'services',
  'price-list',
  'portfolio',
  'reviews',
  'trust-facts',
  'faq',
  'cta',
  'video',
  'posts',
  'form',
  'booking',
  'voucher-shop',
] as const satisfies readonly BlockType[];
