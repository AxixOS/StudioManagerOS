/**
 * The pure rules of onboarding: what is read from a studio's old website, what
 * of a model's answer may be believed, and how a draft site is put together.
 * Exported as `@studio/core/onboarding`; `packages/ai` builds its purposes on
 * these schemas, and the jobs app runs the reader against them.
 */
export { confirm, flat, languageOf, type Confirmed } from './confirm.ts';
export {
  checkCopy,
  copyInputFrom,
  copyInputSchema,
  copySchema,
  type CopyCheck,
  type CopyInput,
  type SiteCopy,
  type WrittenCopy,
} from './copy.ts';
export {
  draftSite,
  type DraftInput,
  type DraftPage,
  type DraftPicture,
  type DraftRating,
} from './draft.ts';
export {
  ATTEMPTS,
  extractionInputSchema,
  extractionSchema,
  PRICE_CURRENCIES,
  READER,
  readPageSchema,
  SITE_LANGUAGES,
  siteFactsSchema,
  type Extraction,
  type ExtractionInput,
  type LeftOut,
  type OfferedService,
  type PriceCurrency,
  type ReadPage,
  type SiteFacts,
  type SiteLanguage,
  type StatedPrice,
} from './facts.ts';
export {
  progressSchema,
  REFUSALS,
  runSummarySchema,
  type Progress,
  type ProgressCode,
  type Refusal,
  type RunSummary,
} from './progress.ts';
export {
  amountsIn,
  isQuotation,
  namesCurrency,
  readPriceLine,
  tidyLine,
  type PriceLine,
} from './price-line.ts';
export { sourceUrlSchema, tidySourceUrl } from './source.ts';
export { speaks, voiceOf, type Voice } from './voice.ts';
export {
  checkDescription,
  DESCRIBE_MEDIA_TYPES,
  describeInputSchema,
  describeOutputSchema,
  type DescribeInput,
  type DescribeOutput,
  type DescriptionProblem,
} from './describe.ts';
