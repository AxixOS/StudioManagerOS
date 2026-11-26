/**
 * Where an email goes is decided here and nowhere else (ADR 0012): by the
 * environment, never by the caller. Outside production nothing can reach a
 * real inbox (non-negotiable 5).
 */
import { emailDestination, type EmailDestination, type Env } from '@studio/config/env';
import type { Database } from '@studio/db';
import type { EmailTransport, TransportKind } from '../message.ts';
import { mailpitTransport } from './mailpit.ts';
import { resendTransport } from './resend.ts';
import { sandboxTransport } from './sandbox.ts';

const KIND: Record<EmailDestination, TransportKind> = {
  mailpit: 'mailpit',
  sandbox: 'sandbox',
  provider: 'resend',
};

/** The rule itself lives in `@studio/config`, so the web app can ask it without importing a sender. */
export function emailTransportKind(env: Pick<Env, 'APP_ENV' | 'SIDE_EFFECTS'>): TransportKind {
  return KIND[emailDestination(env)];
}

export interface TransportOptions {
  env: Pick<Env, 'APP_ENV' | 'SIDE_EFFECTS' | 'MAILPIT_URL' | 'RESEND_API_KEY'>;
  db: Database;
  /** Replaced in tests to count the calls that leave the process. */
  fetch?: typeof fetch;
}

export function createEmailTransport(options: TransportOptions): EmailTransport {
  const send = options.fetch ?? fetch;
  switch (emailTransportKind(options.env)) {
    case 'mailpit': {
      if (options.env.MAILPIT_URL === undefined) {
        throw new Error('MAILPIT_URL is not set, so there is nowhere to catch email.');
      }
      return mailpitTransport(options.env.MAILPIT_URL, send);
    }
    case 'sandbox':
      return sandboxTransport(options.db);
    case 'resend': {
      if (options.env.RESEND_API_KEY === undefined) {
        throw new Error('RESEND_API_KEY is not set, so live email cannot be sent.');
      }
      return resendTransport(options.env.RESEND_API_KEY, send);
    }
  }
}
