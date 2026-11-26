/**
 * Signing in by emailed link, split in two so that no side effect happens in a
 * request (non-negotiable 4) and the token never travels through the job queue:
 *
 *   web   requestSignInLink()  records the request and an outbox event. Ids only.
 *   jobs  deliverSignInLink()  mints the link and emails it.
 */
import { emailSchema, localeSchema } from '@studio/core';
import type { Relay } from '@studio/core/kernel';
import { queries, type Database } from '@studio/db';
import { z } from 'zod';
import type { Auth } from './auth.ts';

/** A path inside the app. Never another site: `//host` and back-slashes are refused. */
export const safePathSchema = z
  .string()
  // An authorization carried on after the emailed link holds a whole authorize request.
  .max(2048)
  .regex(/^\/(?!\/)[^\\\s]*$/, 'not_a_path');

export const signInRequestSchema = z.strictObject({
  email: emailSchema,
  locale: localeSchema,
  redirectTo: safePathSchema.optional(),
});

/** One address may ask for this many links in this many minutes. Further requests are dropped quietly. */
export const SIGN_IN_LIMIT = { requests: 5, minutes: 15 } as const;

/** Where a person lands after signing in when they asked for nothing else. */
export const AFTER_SIGN_IN = '/start';

const MINUTE = 60_000;

export interface RequestSignInDeps {
  db: Database;
  relay: Relay;
  now?: () => Date;
}

/**
 * Records that someone asked for a sign-in link. Returns the same thing whether
 * or not a link will be sent, so the caller cannot tell an over-asked address
 * from a fresh one, and neither can whoever is watching the screen.
 * Throws a `ZodError` if the input is not an email address.
 */
export async function requestSignInLink(
  deps: RequestSignInDeps,
  input: z.input<typeof signInRequestSchema>,
): Promise<{ recorded: boolean }> {
  const request = signInRequestSchema.parse(input);
  const now = (deps.now ?? (() => new Date()))();
  const since = new Date(now.getTime() - SIGN_IN_LIMIT.minutes * MINUTE);

  const event = await deps.db.withPlatform(async (tx) => {
    const recent = await queries.identity.countSignInRequests(tx, request.email, since);
    if (recent >= SIGN_IN_LIMIT.requests) return undefined;
    const row = await queries.identity.insertSignInRequest(tx, {
      email: request.email,
      locale: request.locale,
      redirectTo: request.redirectTo ?? null,
    });
    return queries.outbox.insertOutboxEvent(tx, {
      studioId: null,
      eventName: 'auth/sign-in.requested',
      payload: { signInRequestId: row.id },
    });
  });

  if (event !== undefined) await deps.relay.deliver(null, [event]);
  return { recorded: event !== undefined };
}

export interface DeliverSignInDeps {
  db: Database;
  /** An instance built with `sendMagicLink`: the jobs app's. */
  auth: Auth;
  now?: () => Date;
}

/**
 * Mints the link for a recorded request and has it emailed. Safe to call again:
 * a request that was already answered, or is too old to matter, is skipped.
 */
export async function deliverSignInLink(
  deps: DeliverSignInDeps,
  signInRequestId: string,
): Promise<'sent' | 'skipped'> {
  const now = deps.now ?? (() => new Date());
  const request = await deps.db.withPlatform((tx) =>
    queries.identity.findSignInRequest(tx, signInRequestId),
  );
  if (request === undefined || request.sentAt !== null) return 'skipped';
  // Nobody is still waiting for a link they asked for an hour ago.
  if (now().getTime() - request.createdAt.getTime() > 60 * MINUTE) return 'skipped';

  await deps.auth.api.signInMagicLink({
    body: {
      email: request.email,
      callbackURL: request.redirectTo ?? AFTER_SIGN_IN,
      errorCallbackURL: '/sign-in',
      metadata: { locale: request.locale, requestId: request.id },
    },
    headers: new Headers(),
  });
  await deps.db.withPlatform((tx) => queries.identity.markSignInRequestSent(tx, request.id, now()));
  return 'sent';
}
