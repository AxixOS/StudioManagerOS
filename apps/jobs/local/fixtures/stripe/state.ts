/**
 * What the stand-in for Stripe remembers while it runs: accounts, Checkout
 * Sessions, refunds and the events it sent. Objects have Stripe's shapes, as
 * far as the platform reads them (ADR 0051). Nothing is kept on disk; a new
 * run starts empty, as a new test account would.
 */
import { randomBytes } from 'node:crypto';

const idOf = (prefix: string): string => `${prefix}_${randomBytes(12).toString('base64url')}`;
const unix = (date: Date = new Date()): number => Math.floor(date.getTime() / 1000);

export interface Account {
  id: string;
  displayName: string;
  email: string | null;
  cardPayments: 'restricted' | 'active';
}

export interface Session {
  id: string;
  account: string;
  status: 'open' | 'complete' | 'expired';
  paymentStatus: 'unpaid' | 'paid';
  amountTotal: number;
  currency: string;
  item: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  clientReferenceId: string | null;
  paymentIntent: string | null;
  applicationFee: number | null;
  expiresAt: number;
  refunded: number;
}

export interface Refund {
  id: string;
  account: string;
  amount: number;
  currency: string;
  paymentIntent: string;
  status: 'succeeded';
  metadata: Record<string, string>;
}

export interface SentEvent {
  id: string;
  type: string;
  account: string;
  /** The session or refund it is about. */
  objectId: string;
  body: string;
  delivered: boolean;
}

export class StripeState {
  readonly accounts = new Map<string, Account>();
  readonly sessions = new Map<string, Session>();
  readonly refunds = new Map<string, Refund>();
  readonly events: SentEvent[] = [];
  /** An idempotency key answers with what it answered the first time, as Stripe's does. */
  readonly answered = new Map<string, { status: number; body: unknown }>();

  /**
   * An account by its id. One made before the stand-in last started is taken back as
   * onboarded: the database on this machine outlives the stand-in's memory, as a real
   * account outlives a restart.
   */
  remembered(id: string): Account | undefined {
    const known = this.accounts.get(id);
    if (known !== undefined || !/^acct_[A-Za-z0-9_-]{8,}$/.test(id)) return known;
    const account: Account = { id, displayName: 'Studio', email: null, cardPayments: 'active' };
    this.accounts.set(id, account);
    return account;
  }

  createAccount(input: { displayName: string; email: string | null }): Account {
    const account: Account = { id: idOf('acct'), ...input, cardPayments: 'restricted' };
    this.accounts.set(account.id, account);
    return account;
  }

  createSession(
    input: Omit<
      Session,
      'id' | 'status' | 'paymentStatus' | 'paymentIntent' | 'expiresAt' | 'refunded'
    > & { lifetimeSeconds: number },
  ): Session {
    const { lifetimeSeconds, ...rest } = input;
    const session: Session = {
      ...rest,
      id: idOf('cs_test'),
      status: 'open',
      paymentStatus: 'unpaid',
      paymentIntent: null,
      expiresAt: unix() + lifetimeSeconds,
      refunded: 0,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  pay(session: Session): void {
    session.status = 'complete';
    session.paymentStatus = 'paid';
    session.paymentIntent = idOf('pi');
  }

  sessionByIntent(account: string, intent: string): Session | undefined {
    return [...this.sessions.values()].find(
      (session) => session.account === account && session.paymentIntent === intent,
    );
  }

  refund(session: Session, amount: number, metadata: Record<string, string>): Refund {
    session.refunded += amount;
    const refund: Refund = {
      id: idOf('re'),
      account: session.account,
      amount,
      currency: session.currency,
      paymentIntent: session.paymentIntent ?? '',
      status: 'succeeded',
      metadata,
    };
    this.refunds.set(refund.id, refund);
    return refund;
  }

  event(type: string, account: string, object: unknown): SentEvent {
    const id = idOf('evt');
    const body = JSON.stringify({
      id,
      object: 'event',
      type,
      account,
      created: unix(),
      livemode: false,
      api_version: 'stand-in',
      data: { object },
    });
    const objectId = (object as { id?: string }).id ?? '';
    const sent: SentEvent = { id, type, account, objectId, body, delivered: false };
    this.events.push(sent);
    return sent;
  }
}

/** A v2 account as the platform reads it: whether it may take cards, and what is still due. */
export const accountObject = (account: Account): unknown => ({
  id: account.id,
  object: 'v2.core.account',
  display_name: account.displayName,
  contact_email: account.email,
  dashboard: 'full',
  livemode: false,
  applied_configurations: ['merchant'],
  configuration: {
    merchant: {
      capabilities: {
        card_payments: { requested: true, status: account.cardPayments },
      },
    },
  },
  requirements: {
    entries:
      account.cardPayments === 'active'
        ? []
        : [
            {
              awaiting_action_from: 'user',
              description: 'business_details.registered_name',
              minimum_deadline: { status: 'currently_due' },
            },
          ],
  },
});

export const sessionObject = (session: Session, origin: string): unknown => ({
  id: session.id,
  object: 'checkout.session',
  mode: 'payment',
  status: session.status,
  payment_status: session.paymentStatus,
  amount_total: session.amountTotal,
  currency: session.currency.toLowerCase(),
  client_reference_id: session.clientReferenceId,
  metadata: session.metadata,
  payment_intent: session.paymentIntent,
  expires_at: session.expiresAt,
  url: session.status === 'open' ? `${origin}/pay/${session.id}` : null,
  success_url: session.successUrl,
  cancel_url: session.cancelUrl,
  livemode: false,
});

export const refundObject = (refund: Refund): unknown => ({
  id: refund.id,
  object: 'refund',
  amount: refund.amount,
  currency: refund.currency.toLowerCase(),
  payment_intent: refund.paymentIntent,
  status: refund.status,
  metadata: refund.metadata,
});
