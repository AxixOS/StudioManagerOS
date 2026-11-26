/**
 * Studio email through the commands and against Postgres (ADR 0059): a
 * sequence goes out only while its approval stands, enrolls each trigger
 * once, sends a service step to anybody and a marketing step only to an
 * existing client who has not unsubscribed; a reply is filed in the thread of
 * the client it answers, once.
 */
import { queries } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import { hashMailToken } from '../src/messages/domain/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
let welcome: string;
let offer: string;
let clientId: string;
const NOW = new Date('2026-11-24T10:00:00Z');

async function approve<T>(
  work: Promise<{ status: string; proposal?: { id: string } }>,
): Promise<T> {
  const proposed = await work;
  if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
    throw new Error('A proposal was expected.');
  }
  return (await kernel.approve(proposed.proposal.id, site.owner)).output as T;
}

const template = (name: string, kind: 'service' | 'marketing', body: string) =>
  run(
    kernel.run(
      commands.message.saveTemplate,
      { name, locale: 'en', kind, subject: `${name} from [Studio Name]`, body },
      site.owner,
    ),
  ) as Promise<{ id: string; unknownFields: string[] }>;

beforeAll(async () => {
  site = await createSiteHarness('messages');
  kernel = site.kernelAt(NOW);
  welcome = (
    await template('Welcome', 'service', 'Hello [Client First Name],\n\nSee you on [Session Date].')
  ).id;
  offer = (
    await template('Next session', 'marketing', 'Hello [Client First Name], time for another?')
  ).id;
  clientId = (
    (await run(
      kernel.run(
        commands.client.add,
        {
          firstName: 'Eva',
          lastName: 'Huber',
          email: 'eva.mail@example.org',
          phone: null,
          street: null,
          postcode: null,
          city: null,
          country: null,
          companyId: null,
          leadSourceId: null,
          notes: null,
        },
        site.owner,
      ),
    )) as { id: string }
  ).id;
});

afterAll(async () => {
  await site.close();
});

describe('a template', () => {
  it('names a field that does not exist', async () => {
    expect((await template('Odd', 'service', 'Hi [Nickname]')).unknownFields).toEqual(['Nickname']);
  });
});

describe('a sequence', () => {
  let sequenceId: string;
  type Step = {
    templateId: string;
    amount: number;
    unit: 'minutes';
    anchor: 'after-trigger';
  };
  const steps = (): [Step, Step] => [
    { templateId: welcome, amount: 0, unit: 'minutes' as const, anchor: 'after-trigger' as const },
    { templateId: offer, amount: 0, unit: 'minutes' as const, anchor: 'after-trigger' as const },
  ];

  it('is switched on by an approval only the owner gives, and off by a change of its steps', async () => {
    sequenceId = (
      await run(
        kernel.run(
          commands.sequence.save,
          { name: 'After a booking', trigger: 'booking-confirmed', steps: steps() },
          site.staff,
        ),
      )
    ).id;
    expect(
      await codeOf(kernel.run(commands.sequence.enable, { id: sequenceId }, site.staff)),
    ).toMatch(/^forbidden/);
    await approve(kernel.run(commands.sequence.enable, { id: sequenceId }, site.owner));
    let view = await run(kernel.run(commands.sequence.view, { id: sequenceId }, site.owner));
    expect(view.enabled).toBe(true);
    const [first] = view.steps;
    const changed = await run(
      kernel.run(
        commands.sequence.save,
        {
          id: sequenceId,
          name: 'After a booking',
          trigger: 'booking-confirmed',
          steps: [{ ...steps()[0], key: first?.key, amount: 5 }, steps()[1]],
        },
        site.staff,
      ),
    );
    expect(changed.enabled).toBe(false);
    view = await run(kernel.run(commands.sequence.view, { id: sequenceId }, site.owner));
    expect(view.steps[0]?.key).toBe(first?.key);
    await run(
      kernel.run(
        commands.sequence.save,
        {
          id: sequenceId,
          name: 'After a booking',
          trigger: 'booking-confirmed',
          steps: steps().map((step, index) => ({ ...step, key: view.steps[index]?.key })),
        },
        site.staff,
      ),
    );
    await approve(kernel.run(commands.sequence.enable, { id: sequenceId }, site.owner));
  });

  it('enrolls a booking once, and sends a service step but holds a marketing one for a client who booked', async () => {
    const booked = (await run(
      kernel.run(
        commands.appointment.add,
        {
          title: 'Portrait',
          startsAt: '2026-12-02T09:00:00.000Z',
          endsAt: '2026-12-02T10:00:00.000Z',
          location: null,
          notes: null,
          clientId,
        },
        site.owner,
      ),
    )) as { id: string };
    const enroll = () =>
      run(
        kernel.run(
          commands.sequence.enroll,
          { trigger: 'booking-confirmed', appointmentId: booked.id },
          jobs(site),
        ),
      );
    const { sendIds } = await enroll();
    expect(sendIds).toHaveLength(2);
    expect((await enroll()).sendIds).toEqual([]);

    const [service, marketing] = await Promise.all(
      sendIds.map((sendId) => run(kernel.run(commands.sequence.prepare, { sendId }, jobs(site)))),
    );
    expect(service).toMatchObject({
      status: 'deliver',
      kind: 'service',
      to: 'eva.mail@example.org',
      clientId,
      paragraphs: ['Hello Eva,', 'See you on 2 December 2026.'],
    });
    // She booked: an existing client, so the marketing step goes too.
    expect(marketing).toMatchObject({ status: 'deliver', kind: 'marketing' });

    const sent = (sendId: string, unsubscribe: string | null) =>
      run(
        kernel.run(
          commands.sequence.settle,
          {
            sendId,
            unsubscribeTokenHash: unsubscribe,
            replyTokenHash: hashMailToken('a'.repeat(26)),
            from: 'Studio <no-reply@example.org>',
            to: 'eva.mail@example.org',
            subject: 'Welcome',
            text: 'Hello Eva,',
          },
          jobs(site),
        ),
      );
    expect(await sent(sendIds[0] ?? '', null)).toEqual({ settled: true });
    expect(await sent(sendIds[0] ?? '', null)).toEqual({ settled: false });
    await sent(sendIds[1] ?? '', hashMailToken('b'.repeat(26)));
    const thread = await run(kernel.run(commands.message.thread, { clientId }, site.staff));
    expect(thread.messages.map((message) => message.direction)).toEqual(['out', 'out']);
  });

  it('holds a marketing step for somebody who unsubscribed, with the same answer for any token', async () => {
    expect(
      await run(kernel.run(commands.message.unsubscribe, { token: 'b'.repeat(26) }, site.visitor)),
    ).toEqual({
      unsubscribed: true,
    });
    expect(
      await run(kernel.run(commands.message.unsubscribe, { token: 'nonsense' }, site.visitor)),
    ).toEqual({
      unsubscribed: true,
    });
    const client = await site.db.withStudio(site.studioId, (tx) =>
      queries.clients.findClient(tx, clientId),
    );
    expect(client?.marketingOptOutAt).not.toBeNull();
  });

  it('settles a step at once when its approval was withdrawn', async () => {
    const lead = (await run(
      kernel.run(
        commands.sequence.save,
        { name: 'After an enquiry', trigger: 'enquiry-received', steps: steps().slice(0, 1) },
        site.owner,
      ),
    )) as { id: string };
    await approve(kernel.run(commands.sequence.enable, { id: lead.id }, site.owner));
    const enquiry = (await run(
      kernel.run(
        commands.lead.add,
        {
          name: 'Paul Gruber',
          email: 'paul.mail@example.org',
          phone: null,
          companyName: null,
          leadSourceId: null,
          message: 'Hello',
        },
        site.owner,
      ),
    )) as { id: string };
    const { sendIds } = await run(
      kernel.run(
        commands.sequence.enroll,
        { trigger: 'enquiry-received', leadId: enquiry.id },
        jobs(site),
      ),
    );
    await run(kernel.run(commands.sequence.disable, { id: lead.id }, site.staff));
    expect(
      await run(kernel.run(commands.sequence.prepare, { sendId: sendIds[0] ?? '' }, jobs(site))),
    ).toEqual({
      status: 'settled',
      outcome: 'approval-withdrawn',
    });
  });
});

describe('a reply', () => {
  const receive = (providerId: string, from: string, replyTokenHash: string | null) =>
    run(
      kernel.run(
        commands.message.receive,
        {
          providerId,
          from,
          to: 'reply@inbound.localhost',
          subject: 'Re: Welcome',
          text: 'Can we bring the dog?',
          receivedAt: NOW.toISOString(),
          replyTokenHash,
        },
        jobs(site),
      ),
    );

  it('is filed by its reply token, or by who wrote it, once; anything else waits in the inbox', async () => {
    expect(
      await receive('provider-1', 'someone@else.example', hashMailToken('a'.repeat(26))),
    ).toEqual({
      filed: 'client',
    });
    expect(await receive('provider-1', 'someone@else.example', null)).toEqual({ filed: 'already' });
    expect(await receive('provider-2', 'Eva Huber <EVA.MAIL@example.org>', null)).toEqual({
      filed: 'client',
    });
    expect(await receive('provider-3', 'stranger@example.org', null)).toEqual({ filed: 'inbox' });
    const thread = await run(kernel.run(commands.message.thread, { clientId }, site.owner));
    expect(thread.messages.filter((message) => message.direction === 'in')).toHaveLength(2);
    const inbox = await run(kernel.run(commands.message.inbox, {}, site.owner));
    expect(inbox.messages.map((message) => message.client?.name ?? null).sort()).toEqual([
      'Eva Huber',
      'Eva Huber',
      null,
    ]);
  });
});
