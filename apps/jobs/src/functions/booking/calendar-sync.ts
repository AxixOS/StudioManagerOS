import { commands, parseEvent } from '@studio/core';
import { seal, unseal } from '@studio/core/booking';
import type { SystemActor } from '@studio/core/kernel';
import type { Container } from '../../container.ts';
import { exchangeCode, GoogleRefused, readBusy } from './google-calls.ts';

/**
 * Reading a studio's Google calendar (ADR 0048). The job decides nothing: it
 * loads the sealed connection through a command, talks to Google, and records
 * what came back, or a code for why nothing did, through another. A booking
 * page whose busy times are old or failed offers no times at all.
 */
type Deps = Pick<Container, 'kernel' | 'env' | 'calendar' | 'googleFetch'>;

const asJobs = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

type Failure =
  'google_unreachable' | 'google_refused' | 'google_answer_unreadable' | 'token_unreadable';
export type ReadOutcome =
  { outcome: 'read'; busy: number } | { outcome: 'failed'; failure: Failure } | { outcome: 'gone' };

async function failed(c: Deps, studioId: string, failure: Failure): Promise<ReadOutcome> {
  await c.kernel.run(commands.calendar.recordFailure, { failure }, asJobs(studioId));
  return { outcome: 'failed', failure };
}

/** Finish a connection if it waits for its code to be exchanged, then read its busy times. */
export async function readCalendar(
  c: Deps,
  studioId: string,
  now: Date = new Date(),
): Promise<ReadOutcome> {
  const loaded = await c.kernel.run(commands.calendar.connection, {}, asJobs(studioId));
  if (loaded.status !== 'done') throw new Error('Loading a connection must not need approval.');
  const connection = loaded.output.connection;
  if (connection === null) return { outcome: 'gone' };
  // No client at Google on this deployment: nothing can be read, so nothing can be booked.
  if (c.calendar === null) return failed(c, studioId, 'google_unreachable');
  const secret = c.env.AUTH_SECRET;
  try {
    let token =
      connection.sealedToken === null ? undefined : unseal(secret, connection.sealedToken);
    if (connection.sealedToken === null) {
      const code =
        connection.sealedCode === null ? undefined : unseal(secret, connection.sealedCode);
      if (code === undefined) return await failed(c, studioId, 'token_unreadable');
      token = await exchangeCode(c.googleFetch, c.calendar, code, connection.redirectUri);
      await c.kernel.run(
        commands.calendar.recordToken,
        { sealedToken: seal(secret, token) },
        asJobs(studioId),
      );
    }
    if (token === undefined) return await failed(c, studioId, 'token_unreadable');
    // As far ahead as the studio lets anybody book; the command says how far that is.
    const until = new Date(now.getTime() + connection.readAheadDays * 86_400_000);
    const busy = await readBusy(c.googleFetch, c.calendar, token, now, until);
    await c.kernel.run(
      commands.calendar.recordBusy,
      {
        busy: busy.map(({ start, end }) => ({
          start: start.toISOString(),
          end: end.toISOString(),
        })),
      },
      asJobs(studioId),
    );
    return { outcome: 'read', busy: busy.length };
  } catch (error) {
    if (error instanceof GoogleRefused) return failed(c, studioId, error.code);
    throw error;
  }
}

/** Every connected studio, each on its own: one that fails does not hold up the rest. */
export async function sweepCalendars(
  c: Deps & Pick<Container, 'db'>,
  now: Date = new Date(),
): Promise<{ read: number; failed: number }> {
  let read = 0;
  let failedCount = 0;
  for (const studioId of await c.db.calendarConnectedScopes()) {
    try {
      if ((await readCalendar(c, studioId, now)).outcome === 'read') read += 1;
      else failedCount += 1;
    } catch {
      failedCount += 1;
    }
  }
  return { read, failed: failedCount };
}

/** An owner came back from Google: exchange the code and read the busy times at once. */
export const calendarConnect = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'calendar.connect',
      name: 'Connect a studio’s Google calendar',
      triggers: [{ event: 'calendar/connect.requested' }],
      retries: 3,
      // Each connection once: connecting again is a new event.
      idempotency: 'event.data.studioId + "-" + event.id',
      concurrency: [{ key: 'event.data.studioId', limit: 1 }],
    },
    async ({ event, step }) => {
      const { studioId } = parseEvent('calendar/connect.requested', event.data);
      return step.run('exchange the code and read the calendar', () => readCalendar(c, studioId));
    },
  );

/**
 * Every ten minutes, each connected calendar is read again. A booking page
 * whose calendar has not been read for an hour offers nothing (ADR 0048).
 */
export const calendarSweep = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'calendar.sweep',
      name: 'Read every connected Google calendar',
      triggers: [{ cron: '*/10 * * * *' }],
      retries: 2,
      // Never two at once.
      concurrency: { limit: 1 },
    },
    async () => sweepCalendars(c),
  );
