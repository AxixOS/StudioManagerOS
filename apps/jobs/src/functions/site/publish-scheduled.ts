import { commands, parseEvent } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import type { Container } from '../../container.ts';

type Deps = Pick<Container, 'kernel'>;

const asJobs = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

export type CarriedOut = Awaited<ReturnType<typeof carryOut>>;

/** How long after its moment a waiting job wakes: the job system can wake early. */
export const WAKE_MARGIN_MS = 1000;

/** The moment a waiting job asks to be woken at for a publication due at `publishAt`. */
export const afterTheMoment = (publishAt: string): Date =>
  new Date(new Date(publishAt).getTime() + WAKE_MARGIN_MS);

/**
 * Carries out one scheduled publication, if it still stands and its moment has
 * come (ADR 0042). It decides nothing: the command publishes exactly what a
 * person approved, or answers why there is nothing to do.
 */
export async function carryOut(c: Deps, studioId: string, scheduleId: string) {
  const result = await c.kernel.run(
    commands.page.publishScheduled,
    { scheduleId },
    asJobs(studioId),
  );
  if (result.status !== 'done') throw new Error('Carrying out must not need approval.');
  return result.output;
}

/**
 * Everything due in every studio, each schedule on its own: one that cannot be
 * published (a photograph left the library since) does not hold up the rest,
 * and stays past its moment for a person to see.
 */
export async function sweepDue(
  c: Pick<Container, 'kernel' | 'db'>,
  now: Date = new Date(),
): Promise<{ published: number; failed: number }> {
  let published = 0;
  let failed = 0;
  for (const studioId of await c.db.pageSchedulesDueScopes(now)) {
    const due = await c.kernel.run(commands.page.dueSchedules, {}, asJobs(studioId));
    if (due.status !== 'done') throw new Error('Listing must not need approval.');
    for (const scheduleId of due.output.scheduleIds) {
      try {
        if ((await carryOut(c, studioId, scheduleId)).outcome === 'published') published += 1;
      } catch {
        failed += 1;
      }
    }
  }
  return { published, failed };
}

/**
 * A person approved publishing a page at a later moment. Wait for it, then
 * publish. A schedule that was called off or replaced meanwhile is simply not
 * found, and nothing happens.
 */
export const pagePublishScheduled = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'page.publish-scheduled',
      name: 'Publish a page at its moment',
      triggers: [{ event: 'page/publish.scheduled' }],
      retries: 3,
      idempotency: 'event.data.scheduleId',
      concurrency: { key: 'event.data.studioId', limit: 5 },
    },
    async ({ event, step }) => {
      const { studioId, scheduleId, publishAt } = parseEvent('page/publish.scheduled', event.data);
      let until = publishAt;
      // The job system may wake a little before the moment it was given, and asked again for
      // the same moment it wakes early again. So it is asked for a second after the moment: a
      // publication is at most that late. If it still answers "early", the job sleeps again;
      // after a few rounds the sweep is the net.
      for (let round = 1; round <= 3; round += 1) {
        await step.sleepUntil(`wait for the moment (${round})`, afterTheMoment(until));
        const done = await step.run(`publish (${round})`, () => carryOut(c, studioId, scheduleId));
        if (done.outcome !== 'early' || done.publishAt === null) return done;
        until = done.publishAt;
      }
      return { outcome: 'early' as const, publishAt: until };
    },
  );

/**
 * Every five minutes: has a moment come that nobody acted on? The safety net
 * under the job that waits for each schedule. A wait of weeks depends on the
 * job system keeping it; this does not.
 */
export const pageSchedulesSweep = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'page.schedules-sweep',
      name: 'Publish what is overdue',
      triggers: [{ cron: '*/5 * * * *' }],
      retries: 2,
      // Never two at once.
      concurrency: { limit: 1 },
    },
    async () => sweepDue(c),
  );
