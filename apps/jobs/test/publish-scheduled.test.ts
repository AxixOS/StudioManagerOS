/**
 * Scheduled publications, from the jobs app's side, against Postgres
 * (ADR 0042): the sweep finds every studio with something due, carries out
 * each schedule on its own, and leaves alone what is not due yet.
 */
import { randomUUID } from 'node:crypto';
import { commands, registry } from '@studio/core';
import { createKernel, createRelay, type Kernel } from '@studio/core/kernel';
import { asUser, asVisitor, recordingSink, sampleBlocks } from '@studio/core/testing';
import { connectDatabase, queries, type Database } from '@studio/db';
import { demoPeople, demoStudios } from '@studio/db/local';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  afterTheMoment,
  carryOut,
  sweepDue,
  WAKE_MARGIN_MS,
} from '../src/functions/site/publish-scheduled.ts';

const studioId = demoStudios.b.id;
const owner = asUser({
  userId: demoPeople.ownerB.id,
  email: demoPeople.ownerB.email,
  studioId,
  role: 'owner',
});
const HOUR = 3_600_000;

let db: Database;
let kernel: Kernel;

const kernelAt = (now: Date): Kernel =>
  createKernel({ db, registry, relay: createRelay({ db, sink: recordingSink() }), now: () => now });

beforeAll(() => {
  db = connectDatabase({ url: inject('postgres').appUrl, environment: 'test' });
  kernel = createKernel({ db, registry, relay: createRelay({ db, sink: recordingSink() }) });
});

afterAll(async () => {
  await db.close();
});

/** On the studio's clock (London for this demo studio), as a person types it. */
const wallClock = (instant: Date): string =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(instant)
    .replace(' ', 'T');

/** A new page, scheduled by its owner at `approvedAt` for `publishAt`. */
async function scheduled(publishAt: Date, approvedAt: Date) {
  const path = `/scheduled-${randomUUID().slice(0, 8)}`;
  const created = await kernel.run(
    commands.page.create,
    {
      locale: 'en',
      path,
      navOrder: null,
      document: {
        title: 'Later',
        seoTitle: null,
        seoDescription: null,
        blocks: [sampleBlocks.faq],
      },
    },
    owner,
  );
  if (created.status !== 'done') throw new Error('page.create did not run.');
  const pageId = created.output.id;
  const then = kernelAt(approvedAt);
  const proposed = await then.run(
    commands.page.schedulePublish,
    { pageId, version: 1, at: wallClock(publishAt) },
    owner,
  );
  if (proposed.status !== 'proposed') throw new Error('Scheduling must be proposed.');
  await then.approve(proposed.proposal.id, owner);
  return { pageId, path };
}

const isLive = async (path: string): Promise<boolean> => {
  const result = await kernel.run(commands.site.viewPage, { path }, asVisitor(studioId));
  return result.status === 'done' && result.output.page !== null;
};

describe('the sweep of scheduled publications', () => {
  it('publishes what is due and leaves what is still to come', async () => {
    const now = new Date();
    const due = await scheduled(new Date(now.getTime() - HOUR), new Date(now.getTime() - 2 * HOUR));
    const later = await scheduled(new Date(now.getTime() + HOUR), now);

    const swept = await sweepDue({ kernel, db }, now);
    expect(swept.published).toBeGreaterThanOrEqual(1);
    expect(swept.failed).toBe(0);
    expect(await isLive(due.path)).toBe(true);
    expect(await isLive(later.path)).toBe(false);

    // Run again, nothing more happens.
    expect(await sweepDue({ kernel, db }, now)).toEqual({ published: 0, failed: 0 });
  });

  it('a schedule the job carries out twice is published once', async () => {
    const now = new Date();
    const { pageId, path } = await scheduled(
      new Date(now.getTime() - HOUR),
      new Date(now.getTime() - 2 * HOUR),
    );
    const scheduleId = await db.withStudio(
      studioId,
      async (tx) => (await queries.pageSchedules.findScheduleOfPage(tx, pageId))?.id ?? '',
    );
    expect((await carryOut({ kernel }, studioId, scheduleId)).outcome).toBe('published');
    expect((await carryOut({ kernel }, studioId, scheduleId)).outcome).toBe('gone');
    expect(await isLive(path)).toBe(true);
  });
});

describe('the job that waits for a moment', () => {
  it('asks to be woken a second after it, because the job system can wake early', () => {
    expect(afterTheMoment('2026-11-20T08:00:00.000Z').toISOString()).toBe(
      '2026-11-20T08:00:01.000Z',
    );
    expect(WAKE_MARGIN_MS).toBeLessThanOrEqual(1000);
  });
});
