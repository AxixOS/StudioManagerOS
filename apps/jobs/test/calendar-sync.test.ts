/**
 * Reading a studio's Google calendar, from the jobs app's side, against
 * Postgres and the stand-in for Google (ADR 0048): the code is exchanged once,
 * the busy times are kept, and anything that goes wrong is recorded as a code
 * that closes the booking page.
 */
import { commands, registry } from '@studio/core';
import { googleEndpoints, seal } from '@studio/core/booking';
import { createKernel, createRelay, type Kernel } from '@studio/core/kernel';
import { asUser, recordingSink } from '@studio/core/testing';
import type { Env } from '@studio/config/env';
import { connectDatabase, type Database } from '@studio/db';
import { demoPeople, demoStudios } from '@studio/db/local';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { startFixtureSites, type FixtureSites } from '../local/fixtures/server.ts';
import { readCalendar, sweepCalendars } from '../src/functions/booking/calendar-sync.ts';
import { fetchOnThisMachine } from '../src/functions/booking/google-calls.ts';

const studioId = demoStudios.b.id;
const owner = asUser({
  userId: demoPeople.ownerB.id,
  email: demoPeople.ownerB.email,
  studioId,
  role: 'owner',
});
const SECRET = 'only-for-these-tests-0123456789abcdef';
const now = new Date('2026-11-18T09:00:00Z');

let db: Database;
let kernel: Kernel;
let fixtures: FixtureSites;
let deps: Parameters<typeof sweepCalendars>[0];

beforeAll(async () => {
  db = connectDatabase({ url: inject('postgres').appUrl, environment: 'test' });
  kernel = createKernel({
    db,
    registry,
    relay: createRelay({ db, sink: recordingSink() }),
    now: () => now,
  });
  fixtures = await startFixtureSites();
  deps = {
    db,
    kernel,
    env: { AUTH_SECRET: SECRET } as Env,
    calendar: googleEndpoints({ GOOGLE_CALENDAR_URL: fixtures.env.GOOGLE_CALENDAR_URL }) ?? null,
    googleFetch: fetchOnThisMachine,
  };
});

afterAll(async () => {
  await kernel.run(commands.calendar.disconnect, {}, owner);
  await fixtures.stop();
  await db.close();
});

const connectWith = async (sealedCode: string) => {
  const done = await kernel.run(
    commands.calendar.connect,
    { sealedCode, redirectUri: 'http://localhost:3000/api/google/callback' },
    owner,
  );
  expect(done.status).toBe('done');
};

const status = async () => {
  const result = await kernel.run(commands.calendar.status, {}, owner);
  if (result.status !== 'done') throw new Error('calendar.status did not run.');
  return result.output.connection;
};

describe('reading a studio’s Google calendar', () => {
  it('exchanges the code once, keeps the busy times, and reads them again in the sweep', async () => {
    await connectWith(seal(SECRET, 'stand-in-code'));
    const first = await readCalendar(deps, studioId, now);
    expect(first.outcome).toBe('read');
    // One busy hour a day, from now on, for as far as anybody can book: the demo's
    // booking types reach 60 days ahead, and a day more is read.
    expect(await status()).toMatchObject({ status: 'connected', failure: null });
    expect((await status())?.busy).toBeGreaterThanOrEqual(61);
    expect((await status())?.busy).toBeLessThanOrEqual(62);

    // The code is gone; the sweep reads with the token alone, sixty days per question.
    const asked = fixtures.requests.length;
    expect(await sweepCalendars(deps, now)).toEqual({ read: 1, failed: 0 });
    expect(fixtures.requests.slice(asked)).toEqual([
      'google /token',
      'google /calendar/v3/freeBusy',
      'google /calendar/v3/freeBusy',
    ]);
  });

  it('records why, in a code, when Google refuses or what was sealed cannot be opened', async () => {
    await connectWith(seal(SECRET, 'a-code-google-never-gave'));
    expect(await readCalendar(deps, studioId, now)).toEqual({
      outcome: 'failed',
      failure: 'google_refused',
    });
    expect(await status()).toMatchObject({ status: 'failing', failure: 'google_refused' });

    await connectWith(seal('another-secret-that-is-long-enough-too', 'stand-in-code'));
    expect(await readCalendar(deps, studioId, now)).toEqual({
      outcome: 'failed',
      failure: 'token_unreadable',
    });
  });

  it('records that Google could not be reached, or that no Google is set up here', async () => {
    await connectWith(seal(SECRET, 'stand-in-code'));
    const nowhere = { ...deps, googleFetch: () => Promise.reject(new Error('offline')) };
    expect(await readCalendar(nowhere, studioId, now)).toEqual({
      outcome: 'failed',
      failure: 'google_unreachable',
    });
    expect(await readCalendar({ ...deps, calendar: null }, studioId, now)).toEqual({
      outcome: 'failed',
      failure: 'google_unreachable',
    });
  });

  it('does nothing for a studio whose calendar was disconnected', async () => {
    await kernel.run(commands.calendar.disconnect, {}, owner);
    expect(await readCalendar(deps, studioId, now)).toEqual({ outcome: 'gone' });
  });
});
