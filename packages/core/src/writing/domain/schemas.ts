/**
 * What the four writing purposes are given and what they answer (ADR 0061).
 *
 * The model is shown the studio's public content and the brief a person typed,
 * and nothing of a client (plan decision 31). Prices are not among the facts:
 * a draft has no business stating one, and the guard refuses any number the
 * facts do not hold.
 *
 * The answers carry no lengths: what a block can hold is enforced when the
 * answer is checked (`checkWriting`), as in onboarding.
 */
import { z } from 'zod';
import { SITE_LANGUAGES } from '../../onboarding/domain/facts.ts';
import type { DraftValue } from '../../site/domain/draft.ts';

export const WRITING_KINDS = ['section', 'landing-page', 'blog-post', 'translation'] as const;
export const writingKindSchema = z.enum(WRITING_KINDS);
export type WritingKind = z.infer<typeof writingKindSchema>;

/** The purpose that writes each kind, in `packages/ai`. */
export const PURPOSE_OF: Record<WritingKind, `writing.${WritingKind}`> = {
  section: 'writing.section',
  'landing-page': 'writing.landing-page',
  'blog-post': 'writing.blog-post',
  translation: 'writing.translation',
};

const language = z.enum(SITE_LANGUAGES);

/** The longest brief a person may type. */
export const BRIEF_MAX_CHARS = 1000;

export const briefSchema = z.string().trim().min(3).max(BRIEF_MAX_CHARS);

/** What the studio says about itself in public: the facts a draft is written from. */
export const writingFactsSchema = z.strictObject({
  language,
  studioName: z.string().max(200),
  place: z.string().max(200).nullable(),
  /** Sentences of the studio's live pages, as the site says them. */
  about: z.array(z.string().max(2000)).max(80),
  /** The services the site offers, by name and summary, never with a price. */
  services: z
    .array(z.strictObject({ name: z.string().max(120), summary: z.string().max(1000) }))
    .max(30),
});
export type WritingFacts = z.infer<typeof writingFactsSchema>;

/** A section, a landing page and a post are written from the same things. */
export const composeInputSchema = z.strictObject({
  facts: writingFactsSchema,
  /** What the person asked for, in their words. */
  brief: briefSchema,
  /** The page the words are for. */
  pageTitle: z.string().max(200),
});
export type ComposeInput = z.infer<typeof composeInputSchema>;

const writtenSection = z.strictObject({
  heading: z.string(),
  paragraphs: z.array(z.string()),
});
export type WrittenSection = z.infer<typeof writtenSection>;

export const sectionOutputSchema = writtenSection;

export const landingOutputSchema = z.strictObject({
  heroHeading: z.string(),
  heroText: z.string(),
  sections: z.array(writtenSection),
  /** One sentence for search results. */
  searchDescription: z.string(),
});

export const postOutputSchema = z.strictObject({
  title: z.string(),
  searchDescription: z.string(),
  /** The opening paragraph, before the first heading. */
  intro: z.string(),
  sections: z.array(writtenSection),
});

/** One text of a page to translate, under a key that leads back to its place. */
const unit = z.strictObject({ key: z.string().max(12), text: z.string().max(2000) });
export type TranslationUnit = z.infer<typeof unit>;

/** The most texts one page sends: forty blocks of a few texts each. */
export const MAX_UNITS = 400;

export const translationInputSchema = z.strictObject({
  from: language,
  to: language,
  units: z.array(unit).min(1).max(MAX_UNITS),
});
export type TranslationInput = z.infer<typeof translationInputSchema>;

export const translationOutputSchema = z.strictObject({
  units: z.array(z.strictObject({ key: z.string(), text: z.string() })),
});

export type SectionOutput = z.infer<typeof sectionOutputSchema>;
export type LandingOutput = z.infer<typeof landingOutputSchema>;
export type PostOutput = z.infer<typeof postOutputSchema>;
export type TranslationOutput = z.infer<typeof translationOutputSchema>;

/** A block as a draft holds it: without its name, which it gets when it is added to a page. */
export type WrittenBlock = Record<string, DraftValue>;

/** The page's own fields a draft may fill, only where they are empty. */
export const WRITTEN_FIELDS = ['title', 'seoTitle', 'seoDescription'] as const;
export type WrittenField = (typeof WRITTEN_FIELDS)[number];

/** A version that passed the guard: blocks to add, and fields to fill where empty. */
export const writtenSchema = z.strictObject({
  blocks: z.array(z.record(z.string(), z.json())).max(40),
  fields: z.partialRecord(z.enum(WRITTEN_FIELDS), z.string().max(200)),
});
export type Written = z.infer<typeof writtenSchema>;
