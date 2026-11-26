/**
 * The calls the platform makes to Stripe (ADRs 0009, 0051), and nothing else.
 * Accounts are v2, payments and refunds are v1 on the studio's own account,
 * named by the `Stripe-Account` header. Every call that makes something
 * carries an idempotency key, so a retried job never makes it twice.
 *
 * Only this file speaks to Stripe. On this machine and in the suite its
 * address is the stand-in's (`STRIPE_API_URL`), with the local key.
 */
import { z } from 'zod';
import type { CardPaymentState } from '@studio/db';

/** Stripe itself, where the environment names no stand-in. */
export const STRIPE_API = 'https://api.stripe.com';

/** The one API version, as Stripe's Accounts v2 guides name it (ADR 0051). */
export const STRIPE_API_VERSION = '2026-10-28.preview';

export interface StripeConfig {
  baseUrl: string;
  secretKey: string;
  webhookSecret: string;
}

export type StripeFetch = (url: string, init: RequestInit) => Promise<Response>;

/** Stripe answered no, for a reason that a retry would not change. */
export class StripeRefused extends Error {
  readonly code: 'stripe_refused' | 'stripe_answer_unreadable';

  constructor(code: 'stripe_refused' | 'stripe_answer_unreadable', detail: string) {
    super(`${code}: ${detail}`);
    this.code = code;
  }
}

/** `a[b][0][c]=…`: the form Stripe's v1 API reads. */
function formOf(value: unknown, prefix = '', into = new URLSearchParams()): URLSearchParams {
  if (value === undefined || value === null) return into;
  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      formOf(entry, prefix === '' ? key : `${prefix}[${key}]`, into);
    }
    return into;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    into.append(prefix, String(value));
  }
  return into;
}

interface Call {
  method: 'GET' | 'POST';
  path: string;
  /** v2 takes JSON; v1 takes a form. */
  json?: unknown;
  form?: Record<string, unknown>;
  account?: string;
  idempotencyKey?: string;
}

async function call(fetch: StripeFetch, config: StripeConfig, request: Call): Promise<unknown> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${config.secretKey}`,
    'stripe-version': STRIPE_API_VERSION,
  };
  if (request.account !== undefined) headers['stripe-account'] = request.account;
  if (request.idempotencyKey !== undefined) headers['idempotency-key'] = request.idempotencyKey;
  let body: string | undefined;
  if (request.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(request.json);
  } else if (request.form !== undefined) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = formOf(request.form).toString();
  }
  // A network failure or a 5xx is thrown as it is: the job's retries take care of it.
  const answer = await fetch(`${config.baseUrl}${request.path}`, {
    method: request.method,
    headers,
    ...(body === undefined ? {} : { body }),
    signal: AbortSignal.timeout(20_000),
  });
  if (answer.status >= 500 || answer.status === 429) {
    throw new Error(`Stripe answered ${String(answer.status)}; the job tries again.`);
  }
  const parsed: unknown = await answer.json().catch(() => undefined);
  if (!answer.ok) {
    const code = z.object({ error: z.object({ code: z.string() }) }).safeParse(parsed);
    throw new StripeRefused(
      'stripe_refused',
      code.success ? code.data.error.code : String(answer.status),
    );
  }
  if (parsed === undefined) throw new StripeRefused('stripe_answer_unreadable', request.path);
  return parsed;
}

const read = <T>(schema: z.ZodType<T>, value: unknown, what: string): T => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new StripeRefused('stripe_answer_unreadable', what);
  return parsed.data;
};

const accountSchema = z.object({
  id: z.string().regex(/^acct_[A-Za-z0-9_-]+$/),
  configuration: z
    .object({
      merchant: z
        .object({
          capabilities: z
            .object({
              card_payments: z.object({ status: z.string() }).nullish(),
            })
            .nullish(),
        })
        .nullish(),
    })
    .nullish(),
  requirements: z
    .object({
      entries: z
        .array(z.object({ minimum_deadline: z.object({ status: z.string() }).nullish() }))
        .nullish(),
    })
    .nullish(),
});

export interface AccountState {
  id: string;
  cardPayments: CardPaymentState;
  requirementsDue: number;
}

function stateOf(value: unknown): AccountState {
  const account = read(accountSchema, value, 'account');
  const status = account.configuration?.merchant?.capabilities?.card_payments?.status;
  const due = (account.requirements?.entries ?? []).filter((entry) =>
    ['currently_due', 'past_due'].includes(entry.minimum_deadline?.status ?? ''),
  ).length;
  return {
    id: account.id,
    cardPayments: status === 'active' ? 'active' : status === 'pending' ? 'pending' : 'inactive',
    requirementsDue: due,
  };
}

/** A studio's own account: the studio is the merchant, Stripe collects its fees and owns its losses. */
export async function createAccount(
  fetch: StripeFetch,
  config: StripeConfig,
  studio: { id: string; name: string; country: string; currency: string; locale: string },
): Promise<AccountState> {
  const answer = await call(fetch, config, {
    method: 'POST',
    path: '/v2/core/accounts',
    idempotencyKey: `account:${studio.id}`,
    json: {
      display_name: studio.name,
      dashboard: 'full',
      identity: { country: studio.country.toLowerCase() },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      defaults: {
        currency: studio.currency.toLowerCase(),
        responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
        locales: [studio.locale === 'de' ? 'de-AT' : 'en-GB'],
      },
      include: ['configuration.merchant', 'requirements'],
    },
  });
  return stateOf(answer);
}

export async function retrieveAccount(
  fetch: StripeFetch,
  config: StripeConfig,
  accountId: string,
): Promise<AccountState> {
  const include = 'include=configuration.merchant&include=requirements';
  return stateOf(
    await call(fetch, config, {
      method: 'GET',
      path: `/v2/core/accounts/${encodeURIComponent(accountId)}?${include}`,
    }),
  );
}

export async function createOnboardingLink(
  fetch: StripeFetch,
  config: StripeConfig,
  link: { accountId: string; returnUrl: string; refreshUrl: string },
): Promise<{ url: string; expiresAt: string }> {
  const answer = await call(fetch, config, {
    method: 'POST',
    path: '/v2/core/account_links',
    json: {
      account: link.accountId,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          configurations: ['merchant'],
          return_url: link.returnUrl,
          refresh_url: link.refreshUrl,
          collection_options: { fields: 'eventually_due' },
        },
      },
    },
  });
  const parsed = read(
    z.object({ url: z.url(), expires_at: z.iso.datetime({ offset: true }) }),
    answer,
    'account link',
  );
  return { url: parsed.url, expiresAt: new Date(parsed.expires_at).toISOString() };
}

export interface NewSession {
  accountId: string;
  amountMinor: number;
  currency: string;
  name: string;
  successUrl: string;
  cancelUrl: string;
  locale: 'de' | 'en';
  feeMinor: number;
  expiresAt: Date;
  metadata: {
    studio_id: string;
    checkout_id: string;
    document_id?: string;
    voucher_order_id?: string;
    print_order_id?: string;
  };
  idempotencyKey: string;
}

export async function createSession(
  fetch: StripeFetch,
  config: StripeConfig,
  session: NewSession,
): Promise<{ id: string; url: string; expiresAt: string }> {
  const answer = await call(fetch, config, {
    method: 'POST',
    path: '/v1/checkout/sessions',
    account: session.accountId,
    idempotencyKey: session.idempotencyKey,
    form: {
      mode: 'payment',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: session.currency.toLowerCase(),
            unit_amount: session.amountMinor,
            product_data: { name: session.name },
          },
        },
      ],
      success_url: session.successUrl,
      cancel_url: session.cancelUrl,
      client_reference_id: session.metadata.checkout_id,
      metadata: session.metadata,
      locale: session.locale,
      expires_at: Math.floor(session.expiresAt.getTime() / 1000),
      // No fee for now (plan decision 11): at 0 nothing is sent.
      ...(session.feeMinor > 0
        ? { payment_intent_data: { application_fee_amount: session.feeMinor } }
        : {}),
    },
  });
  const parsed = read(
    z.object({ id: z.string().regex(/^cs_[A-Za-z0-9_-]+$/), url: z.url(), expires_at: z.int() }),
    answer,
    'checkout session',
  );
  return {
    id: parsed.id,
    url: parsed.url,
    expiresAt: new Date(parsed.expires_at * 1000).toISOString(),
  };
}

/** A session as Stripe has it now, for the reconciliation: read through `sessionFacts`. */
export async function retrieveSession(
  fetch: StripeFetch,
  config: StripeConfig,
  accountId: string,
  sessionId: string,
): Promise<unknown> {
  return call(fetch, config, {
    method: 'GET',
    path: `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    account: accountId,
  });
}

/** A refund of a payment on the studio's account: read through `refundFactsOf`. */
export async function createRefund(
  fetch: StripeFetch,
  config: StripeConfig,
  refund: {
    accountId: string;
    paymentIntentId: string;
    amountMinor: number;
    refundId: string;
    idempotencyKey: string;
  },
): Promise<unknown> {
  return call(fetch, config, {
    method: 'POST',
    path: '/v1/refunds',
    account: refund.accountId,
    idempotencyKey: refund.idempotencyKey,
    form: {
      payment_intent: refund.paymentIntentId,
      amount: refund.amountMinor,
      metadata: { refund_id: refund.refundId },
    },
  });
}
