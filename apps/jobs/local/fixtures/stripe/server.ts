/**
 * A stand-in for Stripe on `stripe.localhost:<port>` (ADR 0051), so payments
 * can be tried and tested without Stripe. It answers the calls the jobs app
 * makes, with Stripe's shapes:
 *
 *   POST /v2/core/accounts, GET /v2/core/accounts/:id, POST /v2/core/account_links
 *   POST /v1/checkout/sessions, GET /v1/checkout/sessions/:id, POST /v1/refunds
 *
 * and serves the pages a person sees: onboarding (`/onboarding/:account`) and
 * a card form (`/pay/:session`). A payment or a refund is announced to the
 * jobs app as Stripe does it, a signed event on the one webhook.
 *
 * Tests steer it through `/_stand-in/`: list what it sent, send an event
 * again, or hold webhooks back to see the reconciliation find a payment.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { localDev } from '@studio/config/env';
import { formatMoney } from '@studio/core/money';
import { signatureHeader } from '@studio/core/payments';
import { readForm } from './form.ts';
import { checkoutPage, messagePage, onboardingPage } from './pages.ts';
import {
  accountObject,
  refundObject,
  sessionObject,
  StripeState,
  type SentEvent,
  type Session,
} from './state.ts';

export interface StripeStandIn {
  answer(request: IncomingMessage, response: ServerResponse): void;
}

const PAYING = '4242424242424242';
const DECLINED = '4000000000009995';

const send = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};
const html = (response: ServerResponse, status: number, body: string): void => {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  response.end(body);
};
const redirect = (response: ServerResponse, location: string): void => {
  response.writeHead(303, { location });
  response.end();
};
const failure = (response: ServerResponse, status: number, code: string, message: string): void => {
  send(response, status, { error: { type: 'invalid_request_error', code, message } });
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const record = (value: unknown): Record<string, string> =>
  typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, text(entry)]))
    : {};

async function readBody(request: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of request as AsyncIterable<Buffer>) body += chunk.toString();
  return body;
}

export function createStripeStandIn(options: {
  origin: string;
  webhookUrl?: string;
}): StripeStandIn {
  const state = new StripeState();
  let deliver = true;

  /** Posts an event to the jobs app, signed now. A failed delivery stays undelivered. */
  const deliverEvent = async (event: SentEvent): Promise<void> => {
    if (options.webhookUrl === undefined || !deliver) return;
    try {
      const answer = await fetch(options.webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'stripe-signature': signatureHeader(
            localDev.stripe.webhookSecret,
            event.body,
            Math.floor(Date.now() / 1000),
          ),
        },
        body: event.body,
        signal: AbortSignal.timeout(10_000),
      });
      event.delivered = answer.ok;
    } catch {
      event.delivered = false;
    }
  };

  const api = (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
    body: string,
  ): void => {
    if (request.headers.authorization !== `Bearer ${localDev.stripe.secretKey}`) {
      failure(response, 401, 'api_key_invalid', 'The stand-in takes the local key only.');
      return;
    }
    const key = request.headers['idempotency-key'];
    const remembered = typeof key === 'string' ? state.answered.get(key) : undefined;
    if (remembered !== undefined) {
      send(response, remembered.status, remembered.body);
      return;
    }
    const answer = (status: number, answerBody: unknown): void => {
      if (typeof key === 'string') state.answered.set(key, { status, body: answerBody });
      send(response, status, answerBody);
    };
    const path = url.pathname;
    const onAccount = text(request.headers['stripe-account']);

    if (request.method === 'POST' && path === '/v2/core/accounts') {
      const input = JSON.parse(body || '{}') as { display_name?: unknown; contact_email?: unknown };
      const account = state.createAccount({
        displayName: text(input.display_name) || 'Studio',
        email: text(input.contact_email) || null,
      });
      answer(200, accountObject(account));
      return;
    }
    const accountPath = /^\/v2\/core\/accounts\/(acct_[\w-]+)$/.exec(path);
    if (request.method === 'GET' && accountPath !== null) {
      const account = state.remembered(accountPath[1] ?? '');
      if (account === undefined) failure(response, 404, 'resource_missing', 'No such account.');
      else send(response, 200, accountObject(account));
      return;
    }
    if (request.method === 'POST' && path === '/v2/core/account_links') {
      const input = JSON.parse(body || '{}') as {
        account?: unknown;
        use_case?: { account_onboarding?: { return_url?: unknown; refresh_url?: unknown } };
      };
      const account = state.accounts.get(text(input.account));
      const back = input.use_case?.account_onboarding;
      if (account === undefined || back === undefined) {
        failure(response, 400, 'parameter_missing', 'An account and its onboarding use case.');
        return;
      }
      const link = new URL(`${options.origin}/onboarding/${account.id}`);
      link.searchParams.set('return', text(back.return_url));
      link.searchParams.set('refresh', text(back.refresh_url));
      answer(200, {
        object: 'v2.core.account_link',
        account: account.id,
        url: link.toString(),
        created: new Date().toISOString(),
        expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
        use_case: { type: 'account_onboarding' },
      });
      return;
    }

    const account = state.remembered(onAccount);
    if (account === undefined) {
      failure(response, 400, 'account_invalid', 'Name a connected account in Stripe-Account.');
      return;
    }
    if (request.method === 'POST' && path === '/v1/checkout/sessions') {
      if (account.cardPayments !== 'active') {
        failure(response, 400, 'account_not_ready', 'This account cannot take card payments yet.');
        return;
      }
      const form = readForm(body);
      const items = Array.isArray(form.line_items) ? (form.line_items as unknown[]) : [];
      const first = (items[0] ?? {}) as {
        price_data?: Record<string, unknown>;
        quantity?: unknown;
      };
      const price = first.price_data ?? {};
      const amount = Number(text(price.unit_amount)) * Number(text(first.quantity) || '1');
      const intentData = record(form.payment_intent_data);
      const session = state.createSession({
        account: account.id,
        amountTotal: amount,
        currency: text(price.currency).toUpperCase(),
        item: text(record(price.product_data).name),
        successUrl: text(form.success_url),
        cancelUrl: text(form.cancel_url),
        metadata: record(form.metadata),
        clientReferenceId: text(form.client_reference_id) || null,
        applicationFee:
          intentData.application_fee_amount === undefined
            ? null
            : Number(intentData.application_fee_amount),
        lifetimeSeconds:
          Number(text(form.expires_at)) > 0
            ? Number(text(form.expires_at)) - Math.floor(Date.now() / 1000)
            : 24 * 3600,
      });
      answer(200, sessionObject(session, options.origin));
      return;
    }
    const sessionPath = /^\/v1\/checkout\/sessions\/(cs_test_[\w-]+)$/.exec(path);
    if (request.method === 'GET' && sessionPath !== null) {
      const session = state.sessions.get(sessionPath[1] ?? '');
      if (session === undefined || session.account !== account.id) {
        failure(response, 404, 'resource_missing', 'No such checkout session.');
      } else send(response, 200, sessionObject(session, options.origin));
      return;
    }
    if (request.method === 'POST' && path === '/v1/refunds') {
      const form = readForm(body);
      const session = state.sessionByIntent(account.id, text(form.payment_intent));
      const amount = Number(text(form.amount));
      if (session === undefined) {
        failure(response, 404, 'resource_missing', 'No such payment intent.');
        return;
      }
      if (!(amount > 0) || session.refunded + amount > session.amountTotal) {
        failure(response, 400, 'amount_too_large', 'More than is left of the payment.');
        return;
      }
      const refund = state.refund(session, amount, record(form.metadata));
      answer(200, refundObject(refund));
      void deliverEvent(state.event('refund.created', account.id, refundObject(refund)));
      return;
    }
    failure(response, 404, 'not_found', 'The stand-in does not know this call.');
  };

  const pages = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
    body: string,
  ): Promise<boolean> => {
    const onboarding = /^\/onboarding\/(acct_[\w-]+)$/.exec(url.pathname);
    if (onboarding !== null) {
      const account = state.accounts.get(onboarding[1] ?? '');
      if (account === undefined) {
        html(response, 404, messagePage('Link expired', 'Ask the studio app for a new one.'));
      } else if (request.method === 'POST') {
        account.cardPayments = 'active';
        redirect(response, url.searchParams.get('return') ?? '/');
      } else {
        const action = `${url.pathname}${url.search}`;
        html(
          response,
          200,
          onboardingPage({ account: account.id, name: account.displayName, action }),
        );
      }
      return true;
    }
    const paying = /^\/pay\/(cs_test_[\w-]+)$/.exec(url.pathname);
    if (paying === null) return false;
    const session = state.sessions.get(paying[1] ?? '');
    if (session === undefined || session.status !== 'open') {
      html(response, 410, messagePage('This payment page has ended', 'Go back and start again.'));
      return true;
    }
    const draw = (status: number, error?: string): void => {
      html(
        response,
        status,
        checkoutPage({
          business: state.accounts.get(session.account)?.displayName ?? '',
          item: session.item,
          amount: formatMoney(session.amountTotal, session.currency, 'en', { cents: 'always' }),
          action: url.pathname,
          cancelUrl: session.cancelUrl,
          ...(error === undefined ? {} : { error }),
        }),
      );
    };
    if (request.method !== 'POST') {
      draw(200);
      return true;
    }
    const card = (new URLSearchParams(body).get('card') ?? '').replace(/\s+/g, '');
    if (card === DECLINED) {
      draw(402, 'Your card was declined.');
      return true;
    }
    if (card !== PAYING) {
      draw(400, 'Use a test card: 4242 4242 4242 4242.');
      return true;
    }
    state.pay(session);
    await deliverEvent(
      state.event(
        'checkout.session.completed',
        session.account,
        sessionObject(session, options.origin),
      ),
    );
    redirect(response, session.successUrl.replace('{CHECKOUT_SESSION_ID}', session.id));
    return true;
  };

  const control = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> => {
    if (request.method === 'GET' && url.pathname === '/_stand-in/events') {
      send(
        response,
        200,
        state.events.map(({ id, type, account, objectId, delivered }) => ({
          id,
          type,
          account,
          objectId,
          delivered,
        })),
      );
      return;
    }
    const resend = /^\/_stand-in\/events\/(evt_[\w-]+)\/resend$/.exec(url.pathname);
    const event = state.events.find((each) => each.id === resend?.[1]);
    if (request.method === 'POST' && event !== undefined) {
      await deliverEvent(event);
      send(response, 200, { id: event.id, delivered: event.delivered });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/_stand-in/webhooks') {
      deliver = url.searchParams.get('deliver') !== 'off';
      send(response, 200, { deliver });
      return;
    }
    send(response, 404, { error: 'unknown control' });
  };

  return {
    answer(request, response) {
      const url = new URL(request.url ?? '/', options.origin);
      void (async () => {
        try {
          const body = await readBody(request);
          if (url.pathname.startsWith('/_stand-in/')) {
            await control(request, response, url);
          } else if (url.pathname.startsWith('/v1/') || url.pathname.startsWith('/v2/')) {
            api(request, response, url, body);
          } else if (!(await pages(request, response, url, body))) {
            html(response, 404, messagePage('Not found', 'The stand-in has no such page.'));
          }
        } catch {
          if (!response.headersSent)
            failure(response, 500, 'stand_in_failed', 'The stand-in failed.');
        }
      })();
    },
  };
}

export type { Session };
