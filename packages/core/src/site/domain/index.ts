/**
 * The pure parts of the public site: what a page can contain and how a site
 * can look. Safe to import from a browser bundle, like `@studio/core/slug`.
 */
export {
  BLOCK_TYPES,
  blockSchema,
  imagesOf,
  libraryRefsOf,
  MAX_GALLERY_PICTURES,
  POST_LIST_SIZES,
  type Action,
  type Block,
  type BlockOf,
  type BlockType,
  type Pricing,
} from './blocks.ts';
export {
  isInSeason,
  localDate,
  MAX_BLOCKS,
  PAGE_KINDS,
  PAGE_SCHEMA_VERSION,
  pageDocumentSchema,
  pageKindSchema,
  pageTitleSchema,
  readPageBlocks,
  type PageDocument,
  type PageKind,
} from './document.ts';
export {
  draftDocumentSchema,
  finishDraft,
  MAX_DRAFT_CHARACTERS,
  nextBlockId,
  toDraft,
  updateDraft,
  type DraftDocument,
  type DraftIssue,
  type DraftValue,
  type FinishedDraft,
} from './draft.ts';
export {
  createEditingSession,
  editing,
  isDirty,
  maySend,
  startEditing,
  statusOf,
  type Editing,
  type EditingEvent,
  type EditingSession,
  type SaveResult,
  type SaveStatus,
  type Trouble,
} from './editing.ts';
export { BLOCK_FIELDS, fieldLabel, freshRecord, type FieldSpec } from './fields.ts';
export {
  FOOTER_MAX_CHARACTERS,
  footerIn,
  footerSchema,
  footersOf,
  footerTextSchema,
  type Footer,
} from './footer.ts';
export { hrefSchema, isAllowedHref } from './link.ts';
export {
  contrastProblems,
  contrastRatio,
  CONTRAST_RULES,
  DEFAULT_LOOK,
  LAYOUTS,
  lookOrDefault,
  nearestPalette,
  lookSchema,
  PALETTE_NAMES,
  PALETTES,
  type ContrastProblem,
  type Layout,
  type Look,
  type Palette,
  type PaletteName,
  type PaletteTokens,
} from './look.ts';
export {
  altSchema,
  blurSchema,
  DEMO_MEDIA,
  DEMO_MEDIA_NAMES,
  DEMO_MEDIA_PATH,
  imageSchema,
  largestVariant,
  NO_MEDIA,
  photographPaths,
  PICTURE_FORMATS,
  pictureMapSchema,
  pictureRefSchema,
  pictureSchema,
  resolveImage,
  type DemoMediaName,
  type Image,
  type MediaContext,
  type Picture,
  type PictureFormat,
  type PictureMap,
  type ResolvedImage,
} from './media.ts';
export {
  pagePathFrom,
  pagePathSchema,
  PATH_MAX_DEPTH,
  PATH_MAX_LENGTH,
  pathsAbove,
  RESERVED_SEGMENTS,
} from './path.ts';
export {
  plainText,
  proseSchema,
  richTextFromEditor,
  richTextSchema,
  type Prose,
  type RichText,
  type RichTextNode,
  type RichTextSpan,
} from './rich-text.ts';
export {
  addressKey,
  addressLeadsTo,
  MAX_REDIRECTS_AT_ONCE,
  OLD_ADDRESS_MAX_LENGTH,
  oldAddressFrom,
  pagePathFromTyped,
  readRedirectLines,
  redirectLineSchema,
  type RedirectLine,
  type UnreadableLine,
} from './redirect.ts';
export { hostNameOf, routeRequest, SITE_ROUTE, siteOrigin, type SiteRoute } from './host.ts';
export {
  alternatesOf,
  homesOf,
  localeForPath,
  menuOf,
  trailOf,
  type LivePage,
  type LocalePath,
  type PageLink,
} from './outline.ts';
export { postsFor, type PostCandidate, type PostLine } from './posts.ts';
export {
  instantIn,
  LOCAL_TIME,
  localTimeOf,
  MAX_SCHEDULE_DAYS,
  scheduledMoment,
  type ScheduleProblem,
} from './schedule.ts';
export {
  analyticsIdSchema,
  legalPageAt,
  legalPath,
  legalProfileProblems,
  legalProfileSchema,
  type LegalPageKind,
  type LegalProfile,
} from './legal.ts';
export { LEGAL_WORDING, legalPage, type LegalPage } from './legal-texts.ts';
