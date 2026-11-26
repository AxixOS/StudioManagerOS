/**
 * The rules of the print shop (ADR 0055) that need no database: the price of
 * an order, a US address, the key a placement is made with, the lab's event
 * signature, and the facts read from a lab event.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/** What a lab key and a subscription's signing secret are sealed for: neither opens the other. */
export const LAB_KEY_SEAL = 'lab-key';
export const LAB_SIGNING_SEAL = 'lab-signing';

/** The lab of this phase, and the currency it is paid in. */
export const LAB = 'whcc';
export const LAB_CURRENCY = 'USD';
/** The most copies of one print in one order. */
export const QUANTITY_MAX = 20;
/** The lab reads the image for seven days after the order is placed (WHCC's rule). */
export const IMAGE_SIGNED_SECONDS = 7 * 24 * 3600;

/** What the admin suggests as the studio's price: double the lab's (Matt, 23 Nov 2026). */
export const suggestedPrice = (labMinor: number): number => labMinor * 2;

/**
 * What an order costs: its prints, the studio's one shipping fee, and tax at
 * the studio's one rate on both, rounded once on their sum (⚖ for the adviser).
 */
export function priceOrder(order: {
  unitMinor: number;
  quantity: number;
  shippingMinor: number;
  taxBp: number;
}): { subtotalMinor: number; taxMinor: number; totalMinor: number } {
  const subtotalMinor = order.unitMinor * order.quantity;
  const taxMinor = Math.round(((subtotalMinor + order.shippingMinor) * order.taxBp) / 10_000);
  return { subtotalMinor, taxMinor, totalMinor: subtotalMinor + order.shippingMinor + taxMinor };
}

/** The key a print order is placed with. The same order always places with the same key. */
export const placingKey = (orderId: string): string => `print-order:${orderId}`;
/** Our reference on the lab's order: the order's id without dashes, the 32 characters WHCC keeps. */
export const labReference = (orderId: string): string => orderId.replaceAll('-', '');
export const orderIdOfReference = (reference: string): string | undefined =>
  /^[0-9a-f]{32}$/.test(reference)
    ? `${reference.slice(0, 8)}-${reference.slice(8, 12)}-${reference.slice(12, 16)}-${reference.slice(16, 20)}-${reference.slice(20)}`
    : undefined;

const US_STATES = [
  'AL',
  'AK',
  'AZ',
  'AR',
  'CA',
  'CO',
  'CT',
  'DE',
  'DC',
  'FL',
  'GA',
  'HI',
  'ID',
  'IL',
  'IN',
  'IA',
  'KS',
  'KY',
  'LA',
  'ME',
  'MD',
  'MA',
  'MI',
  'MN',
  'MS',
  'MO',
  'MT',
  'NE',
  'NV',
  'NH',
  'NJ',
  'NM',
  'NY',
  'NC',
  'ND',
  'OH',
  'OK',
  'OR',
  'PA',
  'RI',
  'SC',
  'SD',
  'TN',
  'TX',
  'UT',
  'VT',
  'VA',
  'WA',
  'WV',
  'WI',
  'WY',
] as const;

const line = (max: number, missing: string) => z.string().trim().min(1, missing).max(max);

/** A US address a print can be sent to: WHCC drop-ships within the US only (Matt, 23 Nov 2026). */
export const usAddressSchema = z.strictObject({
  name: line(80, 'name_missing'),
  addr1: line(100, 'street_missing'),
  addr2: z.string().trim().max(100).nullable(),
  city: line(60, 'city_missing'),
  state: z.string().trim().toUpperCase().pipe(z.enum(US_STATES, 'state_unknown')),
  zip: z
    .string()
    .trim()
    .regex(/^\d{5}(-\d{4})?$/, 'zip_invalid'),
});
export type UsAddress = z.infer<typeof usAddressSchema>;

// ── The lab's event signature ───────────────────────────────────────────────

export const LAB_SIGNATURE_TOLERANCE_SECONDS = 300;

const mac = (secret: string, timestamp: number, payload: string): string =>
  createHmac('sha256', secret)
    .update(`${String(timestamp)}.${payload}`, 'utf8')
    .digest('hex')
    .toUpperCase();

/** The header WHCC sends with `payload`, signed at `timestamp` (seconds): `t=…,v1=…`, upper-case hex. */
export function labSignatureHeader(secret: string, payload: string, timestamp: number): string {
  return `t=${String(timestamp)},v1=${mac(secret, timestamp, payload)}`;
}

export type LabSignatureVerdict = 'valid' | 'missing' | 'malformed' | 'too_old' | 'mismatch';

/** Checks `WHCC-Signature`: any `v1` that matches, compared in constant time, within the tolerance. */
export function verifyLabSignature(
  secret: string,
  header: string | undefined,
  payload: string,
  now: Date,
  toleranceSeconds: number = LAB_SIGNATURE_TOLERANCE_SECONDS,
): LabSignatureVerdict {
  if (header === undefined || header.trim() === '') return 'missing';
  let timestamp: number | undefined;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, value] = part.trim().split('=', 2);
    if (key === 't' && value !== undefined && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (key === 'v1' && value !== undefined && /^[a-fA-F0-9]{64}$/.test(value)) {
      signatures.push(value.toUpperCase());
    }
  }
  if (timestamp === undefined || signatures.length === 0) return 'malformed';
  if (Math.abs(now.getTime() / 1000 - timestamp) > toleranceSeconds) return 'too_old';
  const expected = Buffer.from(mac(secret, timestamp, payload), 'hex');
  return signatures.some((signature) => timingSafeEqual(Buffer.from(signature, 'hex'), expected))
    ? 'valid'
    : 'mismatch';
}

// ── What a lab event says ───────────────────────────────────────────────────

export const LAB_EVENT_TYPES = ['accepted', 'rejected', 'shipped', 'cancelled'] as const;
export type LabEventType = (typeof LAB_EVENT_TYPES)[number];

export const labEventFacts = z.strictObject({
  /** What makes it the same event when it comes again: the lab's ids and its type. */
  eventKey: z.string().min(1).max(200),
  type: z.enum(LAB_EVENT_TYPES),
  /** Our print order, from the reference we gave the lab. */
  orderId: z.uuid().nullable(),
  submissionId: z.string().max(200).nullable(),
  labOrderId: z.string().max(200).nullable(),
  carrier: z.string().max(100).nullable(),
  trackingNumber: z.string().max(200).nullable(),
  trackingUrl: z.url().max(1000).nullable(),
});
export type LabEventFacts = z.infer<typeof labEventFacts>;

const TYPE_OF: Record<string, LabEventType> = {
  'order.accepted': 'accepted',
  'order.rejected': 'rejected',
  'order.shipped': 'shipped',
  'order.cancelled': 'cancelled',
};

const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : null;

/**
 * The facts kept of a lab event: its kind, our order, the lab's ids and the
 * tracking. Nothing else of it is kept, so the client's address the lab may
 * repeat never reaches the database twice. `undefined` for anything else.
 */
export function readLabEvent(body: unknown): LabEventFacts | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const event = body as Record<string, unknown>;
  const type = typeof event.EventType === 'string' ? TYPE_OF[event.EventType] : undefined;
  if (type === undefined) return undefined;
  const submissionId = text(event.ConfirmationId, 200);
  const labOrderId = text(event.OrderId ?? event.SequenceNumber, 200);
  const reference = text(event.Reference, 32);
  const shipping = Array.isArray(event.ShippingInfo)
    ? (event.ShippingInfo[0] as Record<string, unknown> | undefined)
    : undefined;
  const trackingUrl = text(shipping?.TrackingUrl, 1000);
  const facts = labEventFacts.safeParse({
    eventKey: `${submissionId ?? '-'}:${labOrderId ?? '-'}:${type}`,
    type,
    orderId: reference === null ? null : (orderIdOfReference(reference) ?? null),
    submissionId,
    labOrderId,
    carrier: text(shipping?.Carrier, 100),
    trackingNumber: text(shipping?.TrackingNumber, 200),
    trackingUrl: trackingUrl !== null && /^https:\/\//.test(trackingUrl) ? trackingUrl : null,
  });
  return facts.success ? facts.data : undefined;
}

/** Where an order goes when the lab says something. An order never goes back. */
export function statusAfter(
  current: string,
  event: LabEventType,
): 'accepted' | 'rejected' | 'shipped' | 'cancelled' | undefined {
  const rank: Record<string, number> = {
    placing: 0,
    placed: 1,
    accepted: 2,
    rejected: 3,
    shipped: 3,
    cancelled: 4,
  };
  const now = rank[current];
  if (now === undefined) return undefined;
  if (event === 'accepted' && now < 2) return 'accepted';
  if ((event === 'shipped' || event === 'rejected') && now < 3) return event;
  if (event === 'cancelled' && now < 4) return 'cancelled';
  return undefined;
}
