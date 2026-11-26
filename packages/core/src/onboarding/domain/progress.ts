/**
 * The vocabulary of the progress feed, and of a refusal.
 *
 * A line of the feed is a code and its facts: counts and names, never a
 * sentence. The screen turns it into one in the reader's language. Every
 * number in a line was counted, not estimated (kickoff: "Read 12 pages —
 * found newborn, weddings, headshots").
 */
import { z } from 'zod';

/**
 * Why nothing could be built. Each one names a different situation, so the
 * studio is told what actually happened and what it can do about it.
 */
export const REFUSALS = [
  /** The address is not on the public internet: a private network, this machine. */
  'not_public',
  /** No answer: the name does not resolve, nothing listens, or it took too long. */
  'unreachable',
  /** The site answered, and its answer was "not you": 401, 403, 429 or a bot check. */
  'turned_away',
  /** The site's robots.txt asks readers like ours to stay out, and we do. */
  'robots',
  /** What answered is not a web page. */
  'not_a_website',
  /** The page is put together by scripts in the browser. Our reader does not run scripts. */
  'script_built',
  /** The pages could be read, and there is too little text on them to build from. */
  'too_little',
  /** The platform's budget for this studio's preview is used up. */
  'over_budget',
] as const;
export type Refusal = (typeof REFUSALS)[number];

const count = z.int().min(0).max(100_000);
const line = <Code extends string, Facts extends z.ZodType>(code: Code, facts: Facts) =>
  z.strictObject({ code: z.literal(code), facts });

export const progressSchema = z.discriminatedUnion('code', [
  line('reading', z.strictObject({ host: z.string().max(253) })),
  /**
   * `skipped`: pages the site asks robots not to read, or that could not be fetched.
   * `scripted`: pages on which a script fills in a part the reader therefore did not get.
   * `reviews`: pages on which clients' reviews were left out.
   * The last two came later; a line written before them reads as none of either.
   */
  line(
    'read',
    z.strictObject({
      pages: count,
      skipped: count,
      scripted: count.default(0),
      reviews: count.default(0),
    }),
  ),
  line(
    'services',
    z.strictObject({ names: z.array(z.string().max(120)).max(3), more: count, priced: count }),
  ),
  /** What the model said that the pages do not say. It is not in the draft. */
  line('left_out', z.strictObject({ services: count, prices: count, details: count })),
  line('rating', z.strictObject({ value: z.string().max(4), count })),
  line('no_rating', z.strictObject({ reason: z.enum(['not_looked_up', 'not_found']) })),
  /** `found` on the pages, `kept` after size and shape, `described` and so usable on a page. */
  line('pictures', z.strictObject({ found: count, kept: count, described: count })),
  /** Descriptions a model drafted (plan decision 8c): `drafted` of `asked`; `over_budget` when it stopped for that. */
  line('descriptions', z.strictObject({ asked: count, drafted: count, overBudget: z.boolean() })),
  /** `written: false`: the draft uses the site's own sentences, and `reason` says why. */
  line(
    'copy',
    z.strictObject({
      written: z.boolean(),
      reason: z.enum(['invented', 'refused', 'over_budget']).nullable(),
    }),
  ),
  line('draft', z.strictObject({ pages: count, services: count })),
  line('refused', z.strictObject({ reason: z.enum(REFUSALS) })),
  line('failed', z.strictObject({})),
]);
export type Progress = z.infer<typeof progressSchema>;
export type ProgressCode = Progress['code'];

/** What a run made, for the result screen. The same counts the feed gave, in one place. */
export const runSummarySchema = z.strictObject({
  pagesRead: count,
  services: count,
  prices: count,
  pictures: count,
  leftOut: count,
  draftPages: z.array(z.strictObject({ path: z.string().max(200), title: z.string().max(80) })),
  rating: z.strictObject({ value: z.string().max(4), count }).nullable(),
  copyWritten: z.boolean(),
});
export type RunSummary = z.infer<typeof runSummarySchema>;
