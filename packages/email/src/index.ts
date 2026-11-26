export {
  EmailDeliveryError,
  TRANSPORT_KINDS,
  type EmailMessage,
  type EmailTransport,
  type TransportKind,
} from './message.ts';
export {
  renderBookingEmail,
  renderContractExecutedEmail,
  renderInvitationEmail,
  renderLeadEmail,
  renderMagicLinkEmail,
  renderPortalLinkEmail,
  renderSelectionEmail,
  renderInvoiceEmail,
  renderReceiptEmail,
  renderReminderEmail,
  renderStudioMessage,
  renderVoucherEmail,
  type RenderedEmail,
} from './render.tsx';
export type { BookingMail, BookingProps } from './templates/booking.tsx';
export type { ContractExecutedProps } from './templates/contract.tsx';
export type { InvitationProps } from './templates/invitation.tsx';
export type { LeadProps } from './templates/lead.tsx';
export type { MagicLinkProps } from './templates/magic-link.tsx';
export type { PortalLinkProps, SelectionProps } from './templates/portal.tsx';
export type { ReminderProps } from './templates/reminder.tsx';
export type { StudioMessageProps } from './templates/studio-message.tsx';
export type { InvoiceProps, ReceiptProps } from './templates/invoice.tsx';
export type { VoucherMail, VoucherProps } from './templates/voucher.tsx';
export { EMAIL_LOCALES, type EmailLocale } from './translator.ts';
export {
  createEmailTransport,
  emailTransportKind,
  type TransportOptions,
} from './transports/index.ts';
