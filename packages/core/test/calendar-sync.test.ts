/**
 * A studio's Google calendar through the commands and against Postgres
 * (ADR 0048): connecting is the owner's, its busy times close times on the
 * booking page, and stale or failed busy times close the page altogether.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
const now = new Date('2026-11-16T07:00:00Z');
const later = (hours: number) => site.kernelAt(new Date(now.getTime() + hours * 3_600_000));

beforeAll(async () => {
  site = await createSiteHarness('calendar-sync-one');
  kernel = site.kernelAt(now);
  await run(
    kernel.run(
      commands.bookingType.add,
      {
        name: 'Portrait',
        description: null,
        durationMinutes: 60,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        noticeMinutes: 0,
        horizonDays: 14,
        dailyCap: null,
        stepMinutes: 60,
        location: null,
        price: null,
        cancelUntilHours: 48,
        bookable: true,
      },
      site.owner,
    ),
  );
  await run(
    kernel.run(
      commands.booking.setHours,
      { hours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 540, endMinute: 1020 })) },
      site.owner,
    ),
  );
});

afterAll(async () => {
  await site.close();
});

const tuesday = async (k: Kernel = kernel) =>
  (
    await run(
      k.run(
        commands.booking.availability,
        { typeKey: 'portrait', day: '2026-11-17' },
        site.visitor,
      ),
    )
  ).times.map((time) => time.local);

describe('a studio’s Google calendar', () => {
  it('is connected by the owner only, and is read by the jobs app', async () => {
    const connect = {
      sealedCode: `v1.${'x'.repeat(40)}`,
      redirectUri: 'http://localhost:3000/api/google/callback',
    };
    expect(await codeOf(kernel.run(commands.calendar.connect, connect, site.staff))).toBe(
      'forbidden',
    );
    await run(kernel.run(commands.calendar.connect, connect, site.owner));
    expect(
      (await run(kernel.run(commands.calendar.status, {}, site.staff))).connection?.status,
    ).toBe('connecting');
    // Not read yet: nothing can be booked rather than something that may be taken.
    expect(await tuesday()).toEqual([]);

    const loaded = await run(kernel.run(commands.calendar.connection, {}, jobs(site)));
    expect(loaded.connection?.sealedCode).toBe(connect.sealedCode);
    await run(
      kernel.run(
        commands.calendar.recordToken,
        { sealedToken: `v1.${'t'.repeat(40)}` },
        jobs(site),
      ),
    );
    // 11:00 to 12:30 in Vienna is busy in Google.
    await run(
      kernel.run(
        commands.calendar.recordBusy,
        { busy: [{ start: '2026-11-17T10:00:00.000Z', end: '2026-11-17T11:30:00.000Z' }] },
        jobs(site),
      ),
    );
    expect(await tuesday()).toEqual(['09:00', '10:00', '13:00', '14:00', '15:00', '16:00']);
    expect(
      (await run(kernel.run(commands.calendar.connection, {}, jobs(site)))).connection?.sealedCode,
    ).toBeNull();
  });

  it('closes the booking page when its busy times are old or the last read failed', async () => {
    expect(await tuesday(later(0.5))).toHaveLength(6);
    expect(await tuesday(later(2))).toEqual([]);
    await run(
      kernel.run(commands.calendar.recordFailure, { failure: 'google_unreachable' }, jobs(site)),
    );
    expect(await tuesday()).toEqual([]);
    const status = await run(kernel.run(commands.calendar.status, {}, site.owner));
    expect(status.connection).toMatchObject({
      status: 'failing',
      failure: 'google_unreachable',
      fresh: false,
    });
  });

  it('is gone with its busy times when the owner disconnects it', async () => {
    await run(kernel.run(commands.calendar.disconnect, {}, site.owner));
    expect((await run(kernel.run(commands.calendar.status, {}, site.owner))).connection).toBeNull();
    expect(await tuesday()).toHaveLength(8);
  });
});
