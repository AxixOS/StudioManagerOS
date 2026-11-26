/**
 * Every event a command can put in the outbox (ADR 0007), with the shape of
 * its data. Data carries ids only: a job loads what it needs itself, inside
 * the studio's context, so no personal data sits in the job system's event log.
 *
 * A job validates the event it receives against the same schema.
 */
import { z } from 'zod';

export const EVENTS = {
  /** Someone asked for a sign-in link. A platform event: it belongs to no studio. */
  'auth/sign-in.requested': z.strictObject({ signInRequestId: z.uuid() }),
  /** An approved invitation exists and its email has to go out. */
  'member/invitation.created': z.strictObject({ studioId: z.uuid(), invitationId: z.uuid() }),
  /** An uploaded file is in storage, and its sizes have to be made. */
  'asset/uploaded': z.strictObject({ studioId: z.uuid(), assetId: z.uuid() }),
  /** A photograph passed the point of no return, and its files have to be erased. */
  'asset/erase-due': z.strictObject({ studioId: z.uuid(), assetId: z.uuid() }),
  /** A studio asked for its current website to be read, to build a draft of its new one. */
  'onboarding/run.requested': z.strictObject({ studioId: z.uuid(), runId: z.uuid() }),
  /** A withdrawn invitation is open again, and its email had not gone out before it was withdrawn. */
  'member/invitation.restored': z.strictObject({ studioId: z.uuid(), invitationId: z.uuid() }),
  /** A person approved publishing a page at a later moment. The job waits for it, then publishes. */
  'page/publish.scheduled': z.strictObject({
    studioId: z.uuid(),
    scheduleId: z.uuid(),
    publishAt: z.iso.datetime(),
  }),
  /** A visitor handed in a form and it became an enquiry. The studio is told. */
  'lead/received': z.strictObject({ studioId: z.uuid(), leadId: z.uuid() }),
  /** A visitor booked a time: the client is confirmed, the owners told, a reminder waits. */
  'booking/confirmed': z.strictObject({ studioId: z.uuid(), appointmentId: z.uuid() }),
  /** A booking moved to another time: the client is told, the reminder waits for the new one. */
  'booking/moved': z.strictObject({ studioId: z.uuid(), appointmentId: z.uuid() }),
  /** A booking was cancelled, by the client or the studio: the client is told. */
  'booking/cancelled': z.strictObject({ studioId: z.uuid(), appointmentId: z.uuid() }),
  /** An owner connected the studio's Google calendar: the code is to be exchanged, and the calendar read. */
  'calendar/connect.requested': z.strictObject({ studioId: z.uuid() }),
  // An invoice, quote or credit note was issued: its PDF is made and kept (ADR 0010).
  'document/issued': z.strictObject({ studioId: z.uuid(), documentId: z.uuid() }),
  // A person approved emailing an invoice to its client, with a link to pay it (ADR 0051).
  'document/send.approved': z.strictObject({ studioId: z.uuid(), documentId: z.uuid() }),
  // An owner asked to connect the studio's Stripe account, or to go on with its onboarding.
  'payments/onboarding.requested': z.strictObject({ studioId: z.uuid() }),
  // An owner came back from Stripe's onboarding: whether the account can take cards is read again.
  'payments/account.check-requested': z.strictObject({ studioId: z.uuid() }),
  // A client pressed "Pay": a Checkout Session is made for the balance.
  'payments/checkout.requested': z.strictObject({ studioId: z.uuid(), checkoutId: z.uuid() }),
  // An event from Stripe was kept, and is to be processed.
  'stripe/event.received': z.strictObject({ studioId: z.uuid(), eventId: z.uuid() }),
  // A payment through Stripe was recorded: the receipt goes out, where receipts are on.
  'payment/received': z.strictObject({ studioId: z.uuid(), paymentId: z.uuid() }),
  // A person approved a refund: Stripe is asked for it.
  'payment/refund.approved': z.strictObject({ studioId: z.uuid(), refundId: z.uuid() }),
  // A voucher order was paid: its voucher is issued and sent (ADR 0052).
  'voucher/order.paid': z.strictObject({ studioId: z.uuid(), orderId: z.uuid() }),
  /** A portal link was recorded (asked for, or a gallery sent or about to close): it is made and emailed. */
  'portal/link.created': z.strictObject({ studioId: z.uuid(), linkId: z.uuid() }),
  /** Both parties signed a contract: its PDF is made and kept, and the client gets the executed copy (ADR 0058). */
  'contract/executed': z.strictObject({ studioId: z.uuid(), contractId: z.uuid() }),
  /** A sequence planned a send (ADR 0059): a job waits until it is due, then delivers it. */
  'sequence/send.planned': z.strictObject({ studioId: z.uuid(), sendId: z.uuid() }),
  /** A site editor asked for an AI draft, or another version of one (ADR 0061): a job writes it. */
  'writing/requested': z.strictObject({ studioId: z.uuid(), versionId: z.uuid() }),
  /** The owner asked what the old system holds (ADR 0062): a job counts it. */
  'migration/survey': z.strictObject({ studioId: z.uuid(), runId: z.uuid() }),
  /** An import ended with photographs whose bytes are awaited (ADR 0062): a job copies them. */
  'migration/copy': z.strictObject({ studioId: z.uuid(), runId: z.uuid() }),
  /** The owner approved the import (ADR 0062): a job imports, kind by kind. */
  'migration/import': z.strictObject({ studioId: z.uuid(), runId: z.uuid() }),
  /** The owner approved writing out the studio's data (ADR 0060): a job writes the file. */
  'studio/export.approved': z.strictObject({ studioId: z.uuid(), exportId: z.uuid() }),
  /** A studio added or rechecks its sending domain: the jobs app asks the email provider. */
  'mail/domain.requested': z.strictObject({ studioId: z.uuid(), domainId: z.uuid() }),
  /** A viewer sent the studio their selection of a gallery: the owners are told. */
  'gallery/selection.submitted': z.strictObject({
    studioId: z.uuid(),
    galleryId: z.uuid(),
    viewerId: z.uuid(),
    /** This sending of the selection: one reopened and sent again is told again. */
    submissionId: z.uuid(),
  }),
  /** A ZIP of a gallery was asked for: it is built. */
  'gallery/zip.requested': z.strictObject({ studioId: z.uuid(), zipId: z.uuid() }),
  /** A lab key was typed: the jobs app checks it, registers the event subscription, reads the catalogue. */
  'print/account.connecting': z.strictObject({ studioId: z.uuid(), attemptId: z.uuid() }),
  /** A print was added: the jobs app asks the lab its price, for the admin. */
  'print/product.added': z.strictObject({ studioId: z.uuid(), productId: z.uuid() }),
  /** A print order is paid, or asked to be placed again: the jobs app places it once. */
  'print/order.paid': z.strictObject({
    studioId: z.uuid(),
    orderId: z.uuid(),
    /** This try at placing it: placing again after a failure is a new one, under the same key. */
    attemptId: z.uuid(),
  }),
  /** The lab said something of an order, and it was kept: a job acts on it. */
  'print/event.received': z.strictObject({ studioId: z.uuid(), eventId: z.uuid() }),
  /** A person asked the assistant something; the jobs app answers it (ADR 0056). */
  'assistant/question.asked': z.strictObject({
    studioId: z.uuid(),
    conversationId: z.uuid(),
    messageId: z.uuid(),
  }),
} as const;

export type EventName = keyof typeof EVENTS;
export type EventData<Name extends EventName> = z.infer<(typeof EVENTS)[Name]>;

export const EVENT_NAMES = Object.keys(EVENTS) as EventName[];

export function isEventName(name: string): name is EventName {
  return name in EVENTS;
}

/** Validates data that arrived from the job system. Throws if it does not fit. */
export function parseEvent<Name extends EventName>(name: Name, data: unknown): EventData<Name> {
  return EVENTS[name].parse(data) as EventData<Name>;
}

/** What is handed to the job system. `id` is the outbox row's id, so a second delivery is dropped. */
export interface JobEvent {
  id: string;
  name: string;
  data: unknown;
}

/** The job system, as far as the application needs to know it. */
export interface EventSink {
  send(events: JobEvent[]): Promise<void>;
}
