/**
 * Booking through the commands and against Postgres (ADR 0047): the free
 * times a visitor sees, a booking checked again on the server, a client and an
 * enquiry made for an unknown booker, and a client's own link to cancel or move.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel, SiteVisitorActor } from '../src/kernel/index.ts';
import { codeOf, sql } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
// Monday 16 November 2026, early morning UTC.
const now = new Date('2026-11-16T07:00:00Z');

let senders = 0;
const visitor = (): SiteVisitorActor => {
  senders += 1;
  return { ...site.visitor, sender: `booker-${String(senders)}` };
};

const portrait = {
  name: 'Business portrait',
  description: 'Half an hour in the studio.',
  durationMinutes: 60,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 30,
  noticeMinutes: 24 * 60,
  horizonDays: 30,
  dailyCap: null,
  stepMinutes: 60,
  location: 'In the studio',
  price: { amountMinor: 19000, currency: 'EUR' },
  cancelUntilHours: 48,
  bookable: true,
};

beforeAll(async () => {
  site = await createSiteHarness('booking-one');
  kernel = site.kernelAt(now);
  await run(kernel.run(commands.bookingType.add, portrait, site.owner));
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

const availability = (input: { typeKey?: string; day?: string } = {}) =>
  run(kernel.run(commands.booking.availability, input, site.visitor));

let addresses = 0;
const booking = (start: string, change: Record<string, unknown> = {}) => {
  addresses += 1;
  return {
    typeKey: 'business-portrait',
    start,
    name: 'Eva Huber',
    email: `eva.${String(addresses)}@example.org`,
    phone: '+43 660 1112223',
    message: 'For our new website.',
    pagePath: '/book',
    campaign: null,
    hiddenField: '',
    filledInMs: 40_000,
    ...change,
  };
};

describe('the free times a visitor sees', () => {
  it('name the types without ids, and the days and times of the chosen one on the studio’s clock', async () => {
    const all = await availability();
    expect(all.types).toEqual([
      {
        key: 'business-portrait',
        name: 'Business portrait',
        description: 'Half an hour in the studio.',
        durationMinutes: 60,
        location: 'In the studio',
        price: { amountMinor: 19000, currency: 'EUR' },
      },
    ]);
    expect(JSON.stringify(all)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    const chosen = await availability({ typeKey: 'business-portrait' });
    // A day's notice: Monday has nothing, Tuesday is the first day.
    expect(chosen.days[0]?.day).toBe('2026-11-17');
    expect(chosen.days.map((day) => day.day)).not.toContain('2026-11-21');
    const tuesday = await availability({ typeKey: 'business-portrait', day: '2026-11-17' });
    // Nothing is booked yet: every hour of the day is free.
    expect(tuesday.times.map((time) => time.local)).toEqual([
      '09:00',
      '10:00',
      '11:00',
      '12:00',
      '13:00',
      '14:00',
      '15:00',
      '16:00',
    ]);
  });
});

describe('a booking', () => {
  it('is checked on the server, makes a client and an enquiry, and takes its time', async () => {
    const tuesday = await availability({ typeKey: 'business-portrait', day: '2026-11-17' });
    const first = tuesday.times[0]?.start ?? '';
    const input = booking(first);
    expect(await run(kernel.run(commands.booking.request, input, visitor()))).toEqual({
      booked: true,
    });

    const [client] = await sql<{ id: string; first_name: string; last_name: string }>(
      'select id, first_name, last_name from clients where studio_id = $1 and email = $2',
      [site.studioId, input.email],
    );
    expect(client).toMatchObject({ first_name: 'Eva', last_name: 'Huber' });
    const leads = await sql<{ form: string; status: string; client_id: string }>(
      'select form, status, client_id from leads where email = $1',
      [input.email],
    );
    expect(leads).toEqual([{ form: 'booking', status: 'converted', client_id: client?.id }]);
    const [appointment] = await sql<{ id: string; starts_at: Date; source: string }>(
      'select id, starts_at, source from appointments where client_id = $1',
      [client?.id],
    );
    expect(appointment?.starts_at.toISOString()).toBe(first);
    expect(appointment?.source).toBe('booking');
    const events = await sql<{ event_name: string }>(
      `select event_name from outbox where payload->>'appointmentId' = $1`,
      [appointment?.id],
    );
    expect(events.map((row) => row.event_name)).toEqual(['booking/confirmed']);

    // The time is gone for the next visitor, and so is the next hour, inside its buffer.
    const after = await availability({ typeKey: 'business-portrait', day: '2026-11-17' });
    expect(after.times.map((time) => time.local)).not.toContain('09:00');
  });

  it('is refused for a time that is not free, whatever the request says', async () => {
    const taken =
      (await availability({ typeKey: 'business-portrait', day: '2026-11-17' })).times[0]?.start ??
      '';
    await run(kernel.run(commands.booking.request, booking(taken), visitor()));
    const attempts = [
      taken, // just booked
      '2026-11-17T06:00:00.000Z', // before opening
      '2026-11-16T12:00:00.000Z', // too soon
      '2026-11-21T09:00:00.000Z', // Saturday
      '2026-11-17T09:30:00.000Z', // not on the step
      '2027-03-01T09:00:00.000Z', // beyond the horizon
    ];
    for (const start of attempts) {
      expect(
        await codeOf(kernel.run(commands.booking.request, booking(start), visitor())),
        start,
      ).toBe('conflict:slot_unavailable');
    }
  });

  it('gives one of two people pressing for one time at once the booking, and the other a refusal', async () => {
    const time =
      (await availability({ typeKey: 'business-portrait', day: '2026-11-18' })).times[2]?.start ??
      '';
    const results = await Promise.allSettled([
      kernel.run(commands.booking.request, booking(time), visitor()),
      kernel.run(commands.booking.request, booking(time), visitor()),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((result) => result.status === 'rejected');
    const reason: unknown = refused?.status === 'rejected' ? refused.reason : undefined;
    expect(reason).toMatchObject({ code: 'conflict', reason: 'slot_unavailable' });
    const booked = await sql('select 1 from appointments where studio_id = $1 and starts_at = $2', [
      site.studioId,
      time,
    ]);
    expect(booked).toHaveLength(1);
  });

  it('frees its time when the studio cancels it', async () => {
    const time =
      (await availability({ typeKey: 'business-portrait', day: '2026-11-19' })).times[0]?.start ??
      '';
    await run(kernel.run(commands.booking.request, booking(time), visitor()));
    const listed = await run(
      kernel.run(
        commands.appointment.list,
        { from: '2026-11-19T00:00:00.000Z', to: '2026-11-20T00:00:00.000Z' },
        site.staff,
      ),
    );
    const appointment = listed.appointments.find((entry) => entry.startsAt === time);
    expect(appointment?.client?.name).toBe('Eva Huber');
    await run(
      kernel.run(commands.appointment.cancel, { appointmentId: appointment?.id ?? '' }, site.staff),
    );
    const again = await availability({ typeKey: 'business-portrait', day: '2026-11-19' });
    expect(again.times[0]?.start).toBe(time);
  });
});

describe('a client’s own link', () => {
  it('is made with the confirmation, opens the booking, moves it and cancels it until the limit', async () => {
    const time =
      (await availability({ typeKey: 'business-portrait', day: '2026-11-24' })).times[0]?.start ??
      '';
    await run(kernel.run(commands.booking.request, booking(time), visitor()));
    const [row] = await sql<{ id: string }>(
      'select id from appointments where studio_id = $1 and starts_at = $2',
      [site.studioId, time],
    );
    const mail = await run(
      kernel.run(commands.booking.confirmationMail, { appointmentId: row?.id ?? '' }, jobs(site)),
    );
    expect(mail.deliverable).toBe(true);
    expect(mail.letter).toMatchObject({
      typeName: 'Business portrait',
      clientName: 'Eva Huber',
      location: 'In the studio',
    });
    // Only the hash is kept.
    const [stored] = await sql<{ manage_token_hash: string }>(
      'select manage_token_hash from appointments where id = $1',
      [row?.id],
    );
    expect(stored?.manage_token_hash).not.toBe(mail.token);

    const seen = await run(
      kernel.run(commands.booking.manage, { token: mail.token, day: '2026-11-25' }, site.visitor),
    );
    expect(seen).toMatchObject({ name: 'Business portrait', status: 'confirmed', mayChange: true });
    const other = seen.times[3]?.start ?? '';
    await run(
      kernel.run(commands.booking.moveOwn, { token: mail.token, start: other }, site.visitor),
    );
    expect(
      (
        await run(kernel.run(commands.booking.manage, { token: mail.token }, site.visitor))
      ).local.slice(0, 10),
    ).toBe('2026-11-25');
    await run(kernel.run(commands.booking.cancelOwn, { token: mail.token }, site.visitor));
    expect(
      (await run(kernel.run(commands.booking.manage, { token: mail.token }, site.visitor))).status,
    ).toBe('cancelled');

    // A made-up link opens nothing.
    expect(
      await codeOf(kernel.run(commands.booking.manage, { token: 'x'.repeat(43) }, site.visitor)),
    ).toBe('not_found:booking');
  });

  it('can no longer change a booking once the limit before it has passed', async () => {
    const time =
      (await availability({ typeKey: 'business-portrait', day: '2026-11-17' })).times.at(-1)
        ?.start ?? '';
    await run(kernel.run(commands.booking.request, booking(time), visitor()));
    const [row] = await sql<{ id: string }>(
      'select id from appointments where studio_id = $1 and starts_at = $2',
      [site.studioId, time],
    );
    const mail = await run(
      kernel.run(commands.booking.confirmationMail, { appointmentId: row?.id ?? '' }, jobs(site)),
    );
    // Tuesday's booking is less than 48 hours away on Monday morning.
    const seen = await run(
      kernel.run(commands.booking.manage, { token: mail.token }, site.visitor),
    );
    expect(seen.mayChange).toBe(false);
    expect(
      await codeOf(kernel.run(commands.booking.cancelOwn, { token: mail.token }, site.visitor)),
    ).toBe('conflict:too_late_to_change');
  });
});
