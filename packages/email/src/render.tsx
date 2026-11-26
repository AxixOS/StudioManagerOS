/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
/**
 * Turns a template and its data into a subject, an HTML body and a plain-text
 * body. Rendering is pure: it sends nothing and reads nothing.
 */
import type { ReactElement } from 'react';
import { render } from 'react-email';
import {
  InvitationEmail,
  invitationSubject,
  type InvitationProps,
} from './templates/invitation.tsx';
import { BookingEmail, bookingSubject, type BookingProps } from './templates/booking.tsx';
import { StudioMessageEmail, type StudioMessageProps } from './templates/studio-message.tsx';
import {
  ContractExecutedEmail,
  contractExecutedSubject,
  type ContractExecutedProps,
} from './templates/contract.tsx';
import { LeadEmail, leadSubject, type LeadProps } from './templates/lead.tsx';
import { MagicLinkEmail, magicLinkSubject, type MagicLinkProps } from './templates/magic-link.tsx';
import {
  PortalLinkEmail,
  portalLinkSubject,
  SelectionEmail,
  selectionSubject,
  type PortalLinkProps,
  type SelectionProps,
} from './templates/portal.tsx';
import {
  InvoiceEmail,
  invoiceSubject,
  ReceiptEmail,
  receiptSubject,
  type InvoiceProps,
  type ReceiptProps,
} from './templates/invoice.tsx';
import { ReminderEmail, reminderSubject, type ReminderProps } from './templates/reminder.tsx';
import { VoucherEmail, voucherSubject, type VoucherProps } from './templates/voucher.tsx';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

async function toEmail(subject: string, element: ReactElement): Promise<RenderedEmail> {
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  return { subject, html, text };
}

export const renderMagicLinkEmail = (props: MagicLinkProps): Promise<RenderedEmail> =>
  toEmail(magicLinkSubject(props), <MagicLinkEmail {...props} />);

export const renderInvitationEmail = (props: InvitationProps): Promise<RenderedEmail> =>
  toEmail(invitationSubject(props), <InvitationEmail {...props} />);

export const renderLeadEmail = (props: LeadProps): Promise<RenderedEmail> =>
  toEmail(leadSubject(props), <LeadEmail {...props} />);

export const renderBookingEmail = (props: BookingProps): Promise<RenderedEmail> =>
  toEmail(bookingSubject(props), <BookingEmail {...props} />);

export const renderReminderEmail = (props: ReminderProps): Promise<RenderedEmail> =>
  toEmail(reminderSubject(props), <ReminderEmail {...props} />);

export const renderInvoiceEmail = (props: InvoiceProps): Promise<RenderedEmail> =>
  toEmail(invoiceSubject(props), <InvoiceEmail {...props} />);

export const renderReceiptEmail = (props: ReceiptProps): Promise<RenderedEmail> =>
  toEmail(receiptSubject(props), <ReceiptEmail {...props} />);

export const renderPortalLinkEmail = (props: PortalLinkProps): Promise<RenderedEmail> =>
  toEmail(portalLinkSubject(props), <PortalLinkEmail {...props} />);

export const renderSelectionEmail = (props: SelectionProps): Promise<RenderedEmail> =>
  toEmail(selectionSubject(props), <SelectionEmail {...props} />);

export const renderVoucherEmail = (props: VoucherProps): Promise<RenderedEmail> =>
  toEmail(voucherSubject(props), <VoucherEmail {...props} />);

export const renderContractExecutedEmail = (props: ContractExecutedProps): Promise<RenderedEmail> =>
  toEmail(contractExecutedSubject(props), <ContractExecutedEmail {...props} />);

/** A studio's own email (ADR 0059): its subject is the studio's, already filled in. */
export const renderStudioMessage = (props: StudioMessageProps): Promise<RenderedEmail> =>
  toEmail(props.subject, <StudioMessageEmail {...props} />);
