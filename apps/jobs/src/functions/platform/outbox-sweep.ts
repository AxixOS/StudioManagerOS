import type { Container } from '../../container.ts';

/**
 * The safety net of the outbox (ADR 0007). Every minute, hand over any event
 * that was committed but never reached the job system, for example because a
 * process died between the commit and the send. Sending twice is harmless: an
 * event's id is its outbox id, and the job system drops what it has seen.
 */
export const outboxSweep = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'outbox.sweep',
      name: 'Sweep the outbox',
      triggers: [{ cron: '* * * * *' }],
      retries: 1,
      // Never two sweeps at once.
      concurrency: { limit: 1 },
    },
    async () => c.relay.sweep({ minAgeSeconds: 30 }),
  );
