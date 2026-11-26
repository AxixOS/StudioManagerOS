/**
 * A studio's content pack (ADR 0062): its old site's fixed pages as blocks,
 * one file per page, committed. What is not the studio's to publish in a
 * repository, its clients' reviews, stands in the pack as an empty slot that
 * says only how many reviews and words it held. The words themselves come from
 * a file kept outside the repository; without it, invented reviews of the same
 * length stand in, as drawings stand in for photographs in the suite.
 */
import { z } from 'zod';
import { pageDocumentSchema, pageTitleSchema } from '../../site/domain/document.ts';

export const reviewSlotSchema = z.strictObject({
  type: z.literal('reviews'),
  id: z.string(),
  slot: z.string().min(1),
  heading: z.string(),
  /** How many reviews stood there, and how many words they carried. Never who wrote them. */
  count: z.int().min(0).optional(),
  words: z.int().min(0).optional(),
});

export const packPageSchema = z.strictObject({
  /** Its address on the new site, in the one spelling (no slash at the end). */
  path: z.string().startsWith('/'),
  locale: z.enum(['de', 'en']),
  title: pageTitleSchema,
  seoTitle: z.string().nullable(),
  seoDescription: z.string().nullable(),
  /** Where it stands in the menu, as the old site's header listed it; `null` for no place there. */
  navOrder: z.int().min(0).max(999).nullable().optional(),
  /** For a page in the second language: the address of the page it translates. */
  translationOf: z.string().startsWith('/').optional(),
  blocks: z.array(z.record(z.string(), z.unknown())),
  /** What had to be cut or left out when it was made (codes). */
  problems: z.array(z.string()),
  words: z.int().min(0),
});

export type PackPage = z.infer<typeof packPageSchema>;

/** What the pack says about the site as a whole: the foot of its pages, and its analytics ID. */
export const packSiteSchema = z.strictObject({
  footer: z.partialRecord(z.enum(['de', 'en']), z.record(z.string(), z.unknown())),
  analyticsId: z.string().nullable(),
});
export type PackSite = z.infer<typeof packSiteSchema>;
export type ReviewSlot = z.infer<typeof reviewSlotSchema>;

export const privateReviewsSchema = z.array(
  z.strictObject({
    slot: z.string(),
    heading: z.string(),
    source: z.enum(['google', 'direct']).default('direct'),
    items: z.array(
      z.strictObject({
        author: z.string(),
        quote: z.string(),
        context: z.string().optional(),
        rating: z.int().min(1).max(5).optional(),
      }),
    ),
  }),
);
export type PrivateReviews = z.infer<typeof privateReviewsSchema>;

const STAND_IN_WORDS =
  'Wir haben uns sehr wohl gefühlt und die Bilder sind wunderschön geworden ' +
  'die Zeit im Studio war entspannt herzlich und voller Freude';

/** Invented reviews of the given count and length, for a pack without its private part. */
export function standInReviews(count: number, words: number): PrivateReviews[number]['items'] {
  const vocabulary = STAND_IN_WORDS.split(' ');
  const each = Math.max(5, Math.ceil(words / Math.max(1, count)));
  return Array.from({ length: Math.max(1, count) }, (_, index) => ({
    author: `Beispiel ${String.fromCharCode(65 + (index % 26))}.`,
    quote: Array.from({ length: each }, (__, at) => vocabulary[at % vocabulary.length])
      .join(' ')
      .slice(0, 600),
    rating: 5,
  }));
}

/**
 * A pack page as a page document the vocabulary accepts: its review slots
 * filled from the private part, or from invented reviews, or left out when a
 * slot has none. Throws with the vocabulary's own codes when a block is wrong.
 */
export function documentOf(page: PackPage, reviews: PrivateReviews | undefined) {
  const blocks = page.blocks.flatMap((block) => {
    if (block.type !== 'reviews') return [block];
    const slot = reviewSlotSchema.parse(block);
    const piece = reviews?.find((found) => found.slot === slot.slot);
    const items =
      reviews === undefined
        ? (slot.count ?? 0) === 0
          ? []
          : standInReviews(slot.count ?? 0, slot.words ?? 0)
        : (piece?.items ?? []);
    if (items.length === 0) return [];
    return [
      {
        type: 'reviews',
        id: slot.id,
        heading:
          slot.heading === '' ? (page.locale === 'de' ? 'Kundenstimmen' : 'Reviews') : slot.heading,
        items: items.map((item) => ({
          quote: item.quote,
          author: item.author.slice(0, 80),
          ...(item.context === undefined ? {} : { context: item.context.slice(0, 80) }),
          source: piece?.source ?? ('direct' as const),
          ...(item.rating === undefined ? {} : { rating: item.rating }),
        })),
      },
    ];
  });
  return pageDocumentSchema.parse({
    title: page.title,
    seoTitle: page.seoTitle === null ? null : page.seoTitle.slice(0, 70),
    seoDescription: page.seoDescription === null ? null : page.seoDescription.slice(0, 200),
    blocks,
  });
}
