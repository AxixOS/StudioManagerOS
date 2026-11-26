/**
 * Hands committed outbox events to the job system (ADR 0007).
 *
 * Fast path: right after a command commits, its events are sent and marked.
 * Safety net: a job sweeps every minute for events that were never marked, for
 * example because the process died between the commit and the send. The job
 * system drops a second delivery of the same id, so sending twice is harmless.
 */
import { queries, type AnyTx, type Database } from '@studio/db';
import type { EventSink, JobEvent } from '../events.ts';

type OutboxEvent = queries.outbox.OutboxEvent;

export interface Relay {
  /** Never throws: the command has already committed, and the sweeper will retry. */
  deliver(studioId: string | null, events: readonly OutboxEvent[]): Promise<void>;
  /** Sends events older than `minAgeSeconds` that were never handed over, in every scope. */
  sweep(options?: { minAgeSeconds?: number; limit?: number }): Promise<{ sent: number }>;
}

export interface RelayOptions {
  db: Database;
  sink: EventSink;
  now?: () => Date;
  /** Told when a delivery fails. Receives no event data. */
  onError?: (error: unknown) => void;
}

const toJobEvent = (event: OutboxEvent): JobEvent => ({
  id: event.id,
  name: event.eventName,
  data: event.payload,
});

export function createRelay(options: RelayOptions): Relay {
  const now = options.now ?? (() => new Date());

  const inScope = <T>(studioId: string | null, work: (tx: AnyTx) => Promise<T>): Promise<T> =>
    studioId === null ? options.db.withPlatform(work) : options.db.withStudio(studioId, work);

  const send = async (studioId: string | null, events: readonly OutboxEvent[]): Promise<void> => {
    if (events.length === 0) return;
    await options.sink.send(events.map(toJobEvent));
    await inScope(studioId, (tx) =>
      queries.outbox.markOutboxEventsSent(
        tx,
        events.map((event) => event.id),
        now(),
      ),
    );
  };

  return {
    async deliver(studioId, events) {
      try {
        await send(studioId, events);
      } catch (error) {
        options.onError?.(error);
      }
    },

    async sweep({ minAgeSeconds = 30, limit = 100 } = {}) {
      let sent = 0;
      for (const studioId of await options.db.pendingOutboxScopes(minAgeSeconds)) {
        const events = await inScope(studioId, (tx) =>
          queries.outbox.unsentOutboxEvents(tx, { minAgeSeconds, limit }),
        );
        await send(studioId, events);
        sent += events.length;
      }
      return { sent };
    },
  };
}
