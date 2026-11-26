import { commands, parseEvent } from '@studio/core';
import type { ReadEvent } from '@studio/core/payments';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from './account.ts';

/**
 * What Stripe said, kept and acted on (ADRs 0009, 0051). The webhook keeps an
 * event and answers; this job acts on it. Keeping is once per event id, and
 * acting is once per kept event, so a second delivery changes nothing.
 */
type Deps = Pick<Container, 'kernel'>;

/** Keeps what Stripe said; `undefined` when it was kept before. */
export async function keep(
  c: Deps,
  studioId: string,
  event: ReadEvent,
): Promise<string | undefined> {
  const kept = await runAsJobs(
    c.kernel.run(
      commands.stripe.recordEvent,
      { accountId: event.accountId, eventId: event.eventId, type: event.type, facts: event.facts },
      asJobs(studioId),
    ),
  );
  return kept.id ?? undefined;
}

export async function act(c: Deps, studioId: string, eventId: string): Promise<string> {
  const done = await runAsJobs(
    c.kernel.run(commands.stripe.processEvent, { eventId }, asJobs(studioId)),
  );
  return done.outcome;
}

export const stripeEvent = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'stripe.event',
      name: 'Act on an event from Stripe',
      triggers: [{ event: 'stripe/event.received' }],
      retries: 5,
      idempotency: 'event.data.eventId',
      // One at a time per studio: two events about one session take turns anyway.
      concurrency: [{ key: 'event.data.studioId', limit: 1 }],
    },
    async ({ event, step }) => {
      const { studioId, eventId } = parseEvent('stripe/event.received', event.data);
      return step.run('act on it', () => act(c, studioId, eventId));
    },
  );
