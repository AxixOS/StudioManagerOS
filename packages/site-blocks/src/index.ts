/**
 * The one renderer of a studio's public pages (ADR 0013): the blocks, the
 * frame around them, the look as CSS and the data for search engines.
 *
 * It depends on React and on the block vocabulary in `@studio/core/site`, and
 * on no web framework: links are plain links. So the same components can draw
 * the live site, the editor's preview and the onboarding preview.
 */
export { Blocks, type BlockContext } from './blocks/index.tsx';
export { embedUrl, PLAY_SCRIPT } from './blocks/video.tsx';
export { MAIN_ID, NotFoundContent, PageContent, SiteFrame, SitePage } from './chrome/frame.tsx';
export type {
  BookingContext,
  FormContext,
  FormFields,
  VoucherShopContext,
  VoucherValues,
} from './blocks/context.ts';
export { BOOKING_FIELDS } from './blocks/booking.tsx';
export { VOUCHER_FIELDS } from './blocks/voucher-shop.tsx';
export { ManageBooking, type ManagedBooking } from './chrome/manage.tsx';
export { NoInvoice, PaidInvoice, type PayState } from './chrome/invoice.tsx';
export { VoucherOrderPage, type VoucherOrderState } from './chrome/voucher-order.tsx';
export { PortalHome, PortalLinkPage, PortalSignIn, type PortalHomeView } from './chrome/portal.tsx';
export {
  PortalContract,
  PortalQuestionnaire,
  type ContractPageState,
  type ContractProblem,
  type PortalQuestion,
} from './chrome/portal-paperwork.tsx';
export { SIGN_SCRIPT } from './chrome/sign-script.ts';
export { PortalUnsubscribe } from './chrome/portal-unsubscribe.tsx';
export {
  PortalPrintForm,
  PortalPrintOrder,
  PRINT_FIELDS,
  type PrintFormView,
  type PrintOrderState,
  type PrintOrderView,
} from './chrome/portal-prints.tsx';
export {
  PortalClosed,
  PortalGallery,
  PortalNotFound,
  PortalPhoto,
  PortalZip,
  type PortalGalleryView,
  type PortalPhotoView,
  type ShownPicture,
} from './chrome/portal-gallery.tsx';
export { FORM_FIELDS } from './blocks/form.tsx';
export { homeOf, languageLinks, type Page, type Site } from './chrome/header.tsx';
export { SiteDocument, type PreviewNotice, type SiteDocumentProps } from './document.tsx';
export { formatPricing } from './format.ts';
export { pageHead, type PageHead } from './head.ts';
export { robotsTxt, siteIcon, sitemapXml } from './seo.ts';
export { pageUrl, structuredData, structuredDataJson } from './structured-data.ts';
export { lookCss } from './theme.ts';
export {
  LANGUAGE_NAMES,
  SITE_LOCALES,
  siteTranslator,
  type SiteLocale,
  type SiteMessageKey,
  type SiteTranslate,
} from './translator.ts';
