/** One email, ready to hand to a transport. */
export interface EmailMessage {
  /** Which template produced it, e.g. `magic-link`. */
  template: string;
  /** The studio it is sent for, or `null` for a platform email such as a sign-in link. */
  studioId: string | null;
  to: string;
  from: { name: string; address: string };
  subject: string;
  html: string;
  text: string;
  /** Files sent with it, such as a voucher's PDF (ADR 0052). */
  attachments?: readonly { filename: string; contentType: string; content: Buffer }[];
  /** Where a reply goes, if not to the sender: a studio's reply address (ADR 0059). */
  replyTo?: string;
  /** Further headers, such as List-Unsubscribe on marketing email (ADR 0059). */
  headers?: Readonly<Record<string, string>>;
  /** The same key is never sent twice by the provider, however often a job retries. */
  idempotencyKey: string;
}

export const TRANSPORT_KINDS = ['mailpit', 'sandbox', 'resend'] as const;
export type TransportKind = (typeof TRANSPORT_KINDS)[number];

export interface EmailTransport {
  readonly kind: TransportKind;
  send(message: EmailMessage): Promise<{ id: string }>;
}

/** A transport could not hand the message over. Carries a status, never the message. */
export class EmailDeliveryError extends Error {
  constructor(kind: TransportKind, status: number) {
    super(`The ${kind} transport refused the message (status ${status}).`);
    this.name = 'EmailDeliveryError';
  }
}
