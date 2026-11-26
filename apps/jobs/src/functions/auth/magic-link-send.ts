import { deliverSignInLink } from '@studio/auth';
import { parseEvent } from '@studio/core';
import type { Container } from '../../container.ts';

/**
 * Someone asked for a sign-in link. Mint it and email it.
 *
 * The link is created here, inside the process that sends it, so the token is
 * never in an event, in the outbox or in the job system's history. Minting and
 * sending are one unit on purpose: a step result is stored by the job system.
 */
export const magicLinkSend = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'auth.magic-link.send',
      name: 'Send a sign-in link',
      triggers: [{ event: 'auth/sign-in.requested' }],
      retries: 3,
      // One link per request, however often the event is delivered.
      idempotency: 'event.data.signInRequestId',
      concurrency: { limit: 20 },
    },
    async ({ event }) => {
      const { signInRequestId } = parseEvent('auth/sign-in.requested', event.data);
      const outcome = await deliverSignInLink({ db: c.db, auth: c.auth }, signInRequestId);
      return { outcome };
    },
  );
