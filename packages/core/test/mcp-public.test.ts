/**
 * The public MCP server's commands against Postgres (ADR 0057): a customer's
 * AI assistant reads what the site shows and asks for a free time; that is an
 * enquiry and nothing is booked; the studio books it as a proposal, and only a
 * time still free; and a studio that switches its server off answers nothing.
 */
import { queries } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel, McpPublicActor } from '../src/kernel/index.ts';
import { codeOf } from './helpers.ts';
import { run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
// Monday 16 November 2026, early morning UTC.
const now = new Date('2026-11-16T07:00:00Z');

let senders = 0;
const assistant = (): McpPublicActor => {
  senders += 1;
  return {
    kind: 'mcp-public',
    door: 'mcp-public',
    studioId: site.studioId,
    sender: `ai-${String(senders)}`,
  };
};

beforeAll(async () => {
  site = await createSiteHarness('mcp-public');
  kernel = site.kernelAt(now);
  await run(
    kernel.run(
      commands.bookingType.add,
      {
        name: 'Family session',
        description: 'An hour in the studio.',
        durationMinutes: 60,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        noticeMinutes: 24 * 60,
        horizonDays: 30,
        dailyCap: null,
        stepMinutes: 60,
        location: 'In the studio',
        price: { amountMinor: 24000, currency: 'EUR' },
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

const ask = (start: string, email: string) =>
  kernel.run(
    commands.booking.ask,
    {
      typeKey: 'family-session',
      start,
      name: 'Nora Example',
      email,
      phone: null,
      message: 'Two adults and a toddler.',
    },
    assistant(),
  );

describe('a customer’s AI assistant', () => {
  it('reads the types with their prices and the free times, without an id', async () => {
    const free = (await run(
      kernel.run(
        commands.booking.availability,
        { typeKey: 'family-session', day: '2026-11-17' },
        assistant(),
      ),
    )) as { types: { name: string; price: unknown }[]; times: { start: string }[] };
    expect(free.types[0]).toMatchObject({
      name: 'Family session',
      price: { amountMinor: 24000, currency: 'EUR' },
    });
    expect(free.times.length).toBeGreaterThan(0);
    expect(JSON.stringify(free)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    const said = (await run(kernel.run(commands.site.assistants, {}, assistant()))) as {
      answers: boolean;
    };
    expect(said.answers).toBe(true);
  });

  it('asks for a free time, and nothing is booked: it waits as an enquiry with that time', async () => {
    expect(await run(ask('2026-11-17T09:00:00.000Z', 'nora@example.org'))).toEqual({
      asked: true,
    });
    const leads = await site.db.withStudio(site.studioId, (tx) =>
      queries.leads.listLeads(tx, 'new', 100),
    );
    const asked = leads.find((lead) => lead.email === 'nora@example.org');
    expect(asked).toMatchObject({ form: 'assistant', status: 'new' });
    expect(asked?.requestedStart?.toISOString()).toBe('2026-11-17T09:00:00.000Z');
    const appointments = await site.db.withStudio(site.studioId, (tx) =>
      queries.booking.appointmentsBetween(
        tx,
        new Date('2026-11-16T00:00:00Z'),
        new Date('2026-11-30T00:00:00Z'),
      ),
    );
    expect(appointments).toHaveLength(0);
  });

  it('cannot ask for a time that is not free, nor book anything itself', async () => {
    expect(await codeOf(ask('2026-11-17T03:00:00.000Z', 'night@example.org'))).toBe(
      'conflict:slot_unavailable',
    );
    expect(await codeOf(kernel.run(commands.lead.list, { view: 'new' }, assistant()))).toBe(
      'forbidden',
    );
  });
});

describe('the studio', () => {
  it('books the time it was asked for, as a proposal, and only while it is free', async () => {
    await run(ask('2026-11-18T10:00:00.000Z', 'ida@example.org'));
    const leads = await site.db.withStudio(site.studioId, (tx) =>
      queries.leads.listLeads(tx, 'new', 100),
    );
    const asked = leads.find((lead) => lead.email === 'ida@example.org');
    if (asked === undefined) throw new Error('The enquiry was not kept.');
    const proposed = await kernel.run(commands.lead.book, { leadId: asked.id }, site.owner);
    if (proposed.status !== 'proposed') throw new Error('Booking it must be approved.');
    expect(proposed.proposal.preview.facts).toEqual(
      expect.arrayContaining([
        { key: 'name', value: 'Nora Example' },
        { key: 'type', value: 'Family session' },
        { key: 'starts', value: '2026-11-18T10:00:00.000Z' },
      ]),
    );
    const done = await kernel.approve(proposed.proposal.id, site.owner);
    expect((done.output as { appointmentId: string }).appointmentId).toMatch(/^[0-9a-f-]{36}$/);
    // Booked once: asking again for the same enquiry is refused, and the time is taken.
    expect(await codeOf(kernel.run(commands.lead.book, { leadId: asked.id }, site.owner))).toBe(
      'conflict:lead_converted',
    );
    expect(await codeOf(ask('2026-11-18T10:00:00.000Z', 'late@example.org'))).toBe(
      'conflict:slot_unavailable',
    );
  });

  it('switches the server off, as a publication, and then nothing is asked', async () => {
    const proposed = await kernel.run(commands.site.setAssistants, { answers: false }, site.owner);
    if (proposed.status !== 'proposed') throw new Error('Switching it off must be approved.');
    await kernel.approve(proposed.proposal.id, site.owner);
    const said = (await run(kernel.run(commands.site.assistants, {}, assistant()))) as {
      answers: boolean;
    };
    expect(said.answers).toBe(false);
    expect(await codeOf(ask('2026-11-19T10:00:00.000Z', 'off@example.org'))).toBe(
      'forbidden:assistants_off',
    );
  });
});
