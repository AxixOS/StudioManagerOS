import { and, asc, inArray, isNull, sql } from 'drizzle-orm';
import type { AnyTx } from '../client.ts';
import { outbox } from '../schema/index.ts';

export interface OutboxEvent {
  /** Also the id the job system de-duplicates on. */
  id: string;
  studioId: string | null;
  eventName: string;
  payload: unknown;
}

const columns = {
  id: outbox.id,
  studioId: outbox.studioId,
  eventName: outbox.eventName,
  payload: outbox.payload,
};

/** Writes an event in the caller's transaction: it exists if and only if that transaction commits. */
export async function insertOutboxEvent(
  tx: AnyTx,
  event: { studioId: string | null; eventName: string; payload: Record<string, string> },
): Promise<OutboxEvent> {
  const rows = await tx.insert(outbox).values(event).returning(columns);
  return rows[0] as OutboxEvent;
}

/**
 * Events of this transaction's scope that were never handed to the job system
 * and are at least `minAgeSeconds` old. Age is judged by the database's clock,
 * the same one that stamped the rows: comparing against the application's clock
 * could skip an event written in the same millisecond.
 */
export function unsentOutboxEvents(
  tx: AnyTx,
  options: { minAgeSeconds: number; limit: number },
): Promise<OutboxEvent[]> {
  const age = Math.max(0, Math.trunc(options.minAgeSeconds));
  return tx
    .select(columns)
    .from(outbox)
    .where(
      and(isNull(outbox.sentAt), sql`${outbox.createdAt} <= now() - make_interval(secs => ${age})`),
    )
    .orderBy(asc(outbox.createdAt))
    .limit(options.limit);
}

export async function markOutboxEventsSent(tx: AnyTx, ids: string[], now: Date): Promise<void> {
  if (ids.length === 0) return;
  await tx
    .update(outbox)
    .set({ sentAt: now })
    .where(and(inArray(outbox.id, ids), isNull(outbox.sentAt)));
}
