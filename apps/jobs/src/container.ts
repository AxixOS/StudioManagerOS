/**
 * Everything the jobs app works with, built once from the validated environment.
 * This process is the only one that holds an email transport, so it is the only
 * one that can send (non-negotiable 4). It is also the only one that reads and
 * writes files in storage: the web app only signs addresses for a browser.
 */
import { createAi, standInModel, type Ai } from '@studio/ai';
import { anthropicModel } from '@studio/ai/anthropic';
import { createAuth, MAGIC_LINK_MINUTES, type Auth } from '@studio/auth';
import { getEnv, type Env, isOnThisMachine } from '@studio/config/env';
import { product } from '@studio/config/product';
import { commands, registry } from '@studio/core';
import {
  createKernel,
  createRelay,
  eventSinkFromEnv,
  type Kernel,
  type Relay,
} from '@studio/core/kernel';
import { connectDatabase, type Database } from '@studio/db';
import {
  createEmailTransport,
  EMAIL_LOCALES,
  renderMagicLinkEmail,
  type EmailLocale,
  type EmailTransport,
} from '@studio/email';
import { storageFromEnv, type Storage } from '@studio/storage';
import { Inngest } from 'inngest';
import { googleEndpoints, type GoogleEndpoints } from '@studio/core/booking';
import { createFetcher, type Fetcher } from './outbound/fetcher.ts';
import {
  fetchOnThisMachine,
  type Fetcher as GoogleFetch,
} from './functions/booking/google-calls.ts';
import { printPdf } from './functions/invoicing/pdf.ts';
import type { PlacesConfig } from './functions/onboarding/places.ts';
import {
  STRIPE_API,
  type StripeConfig,
  type StripeFetch,
} from './functions/payments/stripe-calls.ts';
import type { LabFetch } from './functions/prints/whcc-calls.ts';
import type { MailProvider } from './functions/messages/resend-calls.ts';

export interface Container {
  env: Env;
  db: Database;
  relay: Relay;
  kernel: Kernel;
  transport: EmailTransport;
  storage: Storage;
  /** The one way to fetch an address somebody gave: public addresses only. */
  fetcher: Fetcher;
  /** The name the website reader goes by, in its user agent and in robots.txt. */
  robotsName: string;
  /** The one way to call a model, metered through the command layer. */
  ai: Ai;
  /** Where a studio's Google rating is asked for, or `null` if nowhere. */
  places: PlacesConfig | null;
  /** Where studios' Google calendars are read: Google, the stand-in on this machine, or `null` (ADR 0048). */
  calendar: GoogleEndpoints | null;
  /** How the calendar calls reach Google: addresses the app fixes, never one somebody typed. */
  googleFetch: GoogleFetch;
  /**
   * Stripe with the platform's key, the stand-in on this machine, or `null` when no key
   * and webhook secret are set: then nothing can be paid by card (ADR 0051).
   */
  stripe: StripeConfig | null;
  /** How the Stripe calls go out: to the address the environment fixes, never one somebody typed. */
  stripeFetch: StripeFetch;
  /**
   * Where the print lab is reached, and where its events come back to (ADR 0055), or `null`
   * when either is unset: then nobody sells prints. Each studio brings its own key.
   */
  lab: { baseUrl: string; eventsUrl: string } | null;
  /** How the lab calls go out: to the address the environment fixes, never one somebody typed. */
  labFetch: LabFetch;
  /**
   * Resend's domain API with the platform's key, the stand-in on this machine, or `null`
   * when neither is set: then a studio's own sending domain cannot be added (ADR 0059).
   */
  mailProvider: MailProvider | null;
  /** Prints HTML to an A4 PDF: the one way the platform makes a PDF (ADR 0010). */
  printPdf: (html: string) => Promise<Buffer>;
  auth: Auth;
  inngest: Inngest;
  /** The sender of platform emails. */
  sender: { name: string; address: string };
}

export const emailLocale = (locale: string): EmailLocale =>
  (EMAIL_LOCALES as readonly string[]).includes(locale) ? (locale as EmailLocale) : 'en';

export function createContainer(env: Env = getEnv()): Container {
  const db = connectDatabase({ url: env.DATABASE_URL, environment: env.APP_ENV });
  const relay = createRelay({
    db,
    sink: eventSinkFromEnv(env),
    onError: (error) => {
      console.error('outbox relay:', error instanceof Error ? error.message : 'unknown error');
    },
  });
  const kernel = createKernel({ db, registry, relay });
  const transport = createEmailTransport({ env, db });
  const storage = storageFromEnv(env);
  const sender = { name: product.name, address: env.EMAIL_FROM };

  // The reader says who it is and where to ask about it. It never pretends to be a browser.
  const robotsName = `${product.name}-reader`;
  const fetcher = createFetcher({
    userAgent: `${robotsName}/1.0 (+${env.APP_URL})`,
    localHosts: env.OUTBOUND_LOCAL_HOSTS,
  });

  // Every call to a model is counted, and paid for, inside the studio it is made for.
  const meter = (studioId: string) =>
    ({ kind: 'system', door: 'system', source: 'jobs', studioId }) as const;
  const ai = createAi({
    model:
      env.AI_MODEL === 'anthropic' && env.ANTHROPIC_API_KEY !== undefined
        ? anthropicModel({
            apiKey: env.ANTHROPIC_API_KEY,
            ...(env.AI_INFERENCE_GEO === undefined ? {} : { inferenceGeo: env.AI_INFERENCE_GEO }),
          })
        : standInModel(),
    ledger: {
      async budgetLeft(studioId, purpose) {
        const budget = await kernel.run(commands.ai.budget, { purpose }, meter(studioId));
        return budget.status === 'done' && budget.output.left;
      },
      async record(studioId, usage) {
        await kernel.run(commands.ai.recordUsage, usage, meter(studioId));
      },
    },
  });

  // Google itself with the platform's key, the stand-in on this machine, or nothing.
  const places: PlacesConfig | null =
    env.GOOGLE_PLACES_API_KEY !== undefined
      ? { baseUrl: 'https://places.googleapis.com', apiKey: env.GOOGLE_PLACES_API_KEY }
      : env.PLACES_URL !== undefined
        ? { baseUrl: env.PLACES_URL, apiKey: 'stand-in', standIn: true }
        : null;

  const auth = createAuth({
    db,
    env,
    async sendMagicLink({ email, url, locale, requestId }) {
      const rendered = await renderMagicLinkEmail({
        locale: emailLocale(locale),
        url,
        expiresInMinutes: MAGIC_LINK_MINUTES,
      });
      await transport.send({
        template: 'magic-link',
        studioId: null,
        to: email,
        from: sender,
        ...rendered,
        idempotencyKey: `sign-in:${requestId}`,
      });
    },
  });

  // With a local dev server configured, the SDK talks to it and skips request signing. A
  // self-hosted Inngest server (ADR 0065) has a base address too, but signs like the cloud.
  const local = env.INNGEST_BASE_URL !== undefined && env.INNGEST_SIGNING_KEY === undefined;
  const inngest = new Inngest({
    id: 'studio-jobs',
    ...(local ? { isDev: true, baseUrl: env.INNGEST_BASE_URL } : {}),
    ...(!local && env.INNGEST_BASE_URL !== undefined
      ? { isDev: false, baseUrl: env.INNGEST_BASE_URL }
      : {}),
    ...(env.INNGEST_EVENT_KEY === undefined ? {} : { eventKey: env.INNGEST_EVENT_KEY }),
  });

  return {
    env,
    db,
    relay,
    kernel,
    transport,
    storage,
    fetcher,
    robotsName,
    ai,
    places,
    calendar: googleEndpoints(env) ?? null,
    // The stand-in only where the environment names it: the guard allows that in development and test alone.
    googleFetch:
      env.GOOGLE_CALENDAR_URL === undefined ? (url, init) => fetch(url, init) : fetchOnThisMachine,
    stripe:
      env.STRIPE_SECRET_KEY === undefined || env.STRIPE_WEBHOOK_SECRET === undefined
        ? null
        : {
            baseUrl: env.STRIPE_API_URL ?? STRIPE_API,
            secretKey: env.STRIPE_SECRET_KEY,
            webhookSecret: env.STRIPE_WEBHOOK_SECRET,
          },
    // The stand-in only where the environment names it, as for Google.
    stripeFetch:
      env.STRIPE_API_URL === undefined ? (url, init) => fetch(url, init) : fetchOnThisMachine,
    lab:
      env.WHCC_API_URL === undefined || env.JOBS_PUBLIC_URL === undefined
        ? null
        : { baseUrl: env.WHCC_API_URL, eventsUrl: `${env.JOBS_PUBLIC_URL}/webhooks/whcc` },
    // The stand-in only on this machine, as for Google and Stripe.
    labFetch:
      env.WHCC_API_URL !== undefined && isOnThisMachine(env.WHCC_API_URL)
        ? fetchOnThisMachine
        : (url, init) => fetch(url, init),
    mailProvider:
      env.RESEND_API_URL !== undefined && isOnThisMachine(env.RESEND_API_URL)
        ? {
            baseUrl: env.RESEND_API_URL,
            apiKey: 're_local-stand-in-not-a-secret',
            fetch: fetchOnThisMachine,
          }
        : env.RESEND_API_KEY !== undefined
          ? {
              baseUrl: env.RESEND_API_URL ?? 'https://api.resend.com',
              apiKey: env.RESEND_API_KEY,
              fetch: (url, init) => fetch(url, init),
            }
          : null,
    printPdf,
    auth,
    inngest,
    sender,
  };
}
