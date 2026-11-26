/**
 * The fixed points of paying through Stripe (ADRs 0009, 0051): the platform's
 * fee, the keys that make a retried call harmless, the smallest amount Stripe
 * takes, and the client's link to an invoice.
 *
 * Pure code.
 */
import { createHash, createHmac } from 'node:crypto';
import { divideHalfUp } from '../../invoicing/domain/totals.ts';

/** The platform's fee on a payment, in basis points: none for now (plan decision 11). */
export const PLATFORM_FEE_BP = 0;

/** The fee on `amountMinor`, rounded half-up. At 0 nothing is sent to Stripe at all. */
export const platformFeeOf = (amountMinor: number, feeBp: number = PLATFORM_FEE_BP): number =>
  Number(divideHalfUp(BigInt(amountMinor) * BigInt(feeBp), 10_000n));

/** The idempotency key of a checkout's session: a retried job gets the same session back. */
export const checkoutKey = (checkoutId: string): string => `checkout:${checkoutId}`;
/** The idempotency key of a refund: approving it once gives back the money once. */
export const refundKey = (refundId: string): string => `refund:${refundId}`;

/**
 * The smallest charge Stripe accepts, in minor units: 0.50 in euros and most
 * currencies. A smaller balance is not offered for card payment.
 */
export const minimumCharge = (currency: string): number =>
  ({ GBP: 30, JPY: 50, HUF: 17_500 })[currency] ?? 50;

/** A Checkout Session lasts this long; Stripe allows 30 minutes to 24 hours. */
export const SESSION_LIFETIME_SECONDS = 24 * 3600;

/** A checkout older than this with no answer from Stripe is asked about (the reconciliation). */
export const RECONCILE_AFTER_MS = 2 * 60_000;

/**
 * The token of a client's link to an invoice: made by the jobs app from the
 * share and the approval that sent it, with the app's secret. A retried send
 * makes the same link, so the email that went out still opens; a new send has
 * a new approval, so it makes a new link. Only its hash is stored.
 */
export const shareTokenFor = (secret: string, shareId: string, approvalId: string): string =>
  createHmac('sha256', secret).update(`invoice-link:${shareId}:${approvalId}`).digest('base64url');

export const hashShareToken = (token: string): string =>
  createHash('sha256').update(`invoice-link:${token}`).digest('base64url');

/** What a token looks like; anything else opens nothing and is not even looked up. */
export const SHARE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Where a client's link to an invoice lives on the studio's site. */
export const SHARE_PREFIX = '/_invoice/';
