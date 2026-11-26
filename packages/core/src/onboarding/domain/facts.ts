/**
 * What onboarding reads from a studio's own website, and what it may believe.
 *
 * Two shapes, on purpose:
 *
 *   - `extractionSchema` is what a model is asked for. Everything in it is to
 *     be copied from the pages: names, sentences, and for every price the
 *     words that state it. A model can still answer with something that is
 *     not on the pages.
 *   - `siteFactsSchema` is what is left after `confirm()` has held each item
 *     against the pages (`confirm.ts`). Only this is ever shown or stored.
 *
 * Client data is not involved anywhere here: these are a business's public
 * pages about itself (ADR 0015).
 */
import { z } from 'zod';

export const SITE_LANGUAGES = ['de', 'en'] as const;
export type SiteLanguage = (typeof SITE_LANGUAGES)[number];

export const PRICE_CURRENCIES = ['EUR', 'GBP', 'CHF', 'USD'] as const;
export type PriceCurrency = (typeof PRICE_CURRENCIES)[number];

/** How much of a site is read, and how little is too little to build from. */
export const READER = {
  /** Pages of one site, the homepage included. */
  maxPages: 10,
  /** Characters of one page that are kept and shown to the model. */
  pageTextLimit: 12_000,
  /** With less text than this in all, there is nothing to build a site from. */
  minUsableCharacters: 400,
  /** Photographs taken over from the old site into the library. */
  maxPictures: 18,
} as const;

/** One page as the reader saw it: its address, its title, and its text with headings marked. */
export const readPageSchema = z.strictObject({
  url: z.string().max(2000),
  title: z.string().max(300),
  text: z.string().max(READER.pageTextLimit),
});
export type ReadPage = z.infer<typeof readPageSchema>;

export const extractionInputSchema = z.strictObject({
  pages: z.array(readPageSchema).min(1).max(READER.maxPages),
});
export type ExtractionInput = z.infer<typeof extractionInputSchema>;

/**
 * What the model is asked for. No lengths here: a structured answer cannot be
 * held to them by the model's own machinery, so `confirm()` enforces them.
 */
export const extractionSchema = z.strictObject({
  /** The language the site is written in. */
  language: z.enum(SITE_LANGUAGES),
  /** The studio's name as its site writes it. */
  studioName: z.string().nullable(),
  /** Where it works, in the site's words: a town, a district, a region. */
  place: z.string().nullable(),
  /** Up to three sentences the site says about the studio itself, copied exactly. */
  about: z.array(z.string()),
  services: z.array(
    z.strictObject({
      /** What the site calls it, copied exactly. */
      name: z.string(),
      /** Up to two sentences the site says about it, copied exactly. */
      summary: z.array(z.string()),
      prices: z.array(
        z.strictObject({
          /** What the price is for, in the site's words. */
          label: z.string(),
          amountMinor: z.int(),
          currency: z.enum(PRICE_CURRENCIES),
          /** The line of the page that states this price, copied exactly. */
          quote: z.string(),
        }),
      ),
    }),
  ),
  email: z.string().nullable(),
  phone: z.string().nullable(),
});
export type Extraction = z.infer<typeof extractionSchema>;

const statedPriceSchema = z.strictObject({
  /** What the price is for, as the line that states it says. */
  label: z.string().min(1).max(120),
  /** `from` only where the site's own words say so ("ab 290 €", "from £120"). */
  kind: z.enum(['fixed', 'from']),
  amountMinor: z.int().min(1).max(100_000_000),
  currency: z.enum(PRICE_CURRENCIES),
  /** The line's words after the amount, which say what the price covers: "pro Stunde", "zzgl. MwSt.". */
  note: z.string().min(1).max(160).nullable().default(null),
});
export type StatedPrice = z.infer<typeof statedPriceSchema>;

const offeredServiceSchema = z.strictObject({
  name: z.string().min(1).max(120),
  /** The site's own words about it, or empty. */
  summary: z.string().max(400),
  prices: z.array(statedPriceSchema).max(12),
});
export type OfferedService = z.infer<typeof offeredServiceSchema>;

/** What was confirmed on the studio's site. A draft is built from this and from nothing else. */
export const siteFactsSchema = z.strictObject({
  language: z.enum(SITE_LANGUAGES),
  studioName: z.string().min(1).max(120).nullable(),
  place: z.string().min(1).max(120).nullable(),
  about: z.array(z.string().min(1).max(400)).max(3),
  services: z.array(offeredServiceSchema).max(12),
  email: z.string().max(200).nullable(),
  phone: z.string().max(40).nullable(),
});
export type SiteFacts = z.infer<typeof siteFactsSchema>;

/** What a model said that the pages do not say. Counted, told to the studio, and left out. */
export interface LeftOut {
  services: number;
  prices: number;
  details: number;
}

/**
 * How often a studio's old site may be read. Each attempt costs the platform
 * something, finished or not, so the count has an end and no parameter can
 * lift it: the old system had a `?force=1` that spent without limit.
 */
export const ATTEMPTS = {
  /** In all, for one studio. */
  max: 5,
  /** Between the start of one attempt and the next. */
  restSeconds: 90,
  /** An attempt that has not ended after this long never will: its job is gone. */
  staleMinutes: 15,
} as const;
