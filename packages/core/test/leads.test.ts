/**
 * Enquiries through the commands and against Postgres (ADR 0045): a visitor's
 * form, the spam rules on real rows, the pipeline and converting to a client.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { commands } from '../src/commands.ts';
import type { SiteVisitorActor } from '../src/kernel/index.ts';
import type { leadSubmitInput } from '../src/leads/commands/submit.ts';
import { auditOf, codeOf, sql } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let other: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('leads-one');
  other = await createSiteHarness('leads-two');
});

afterAll(async () => {
  await site.close();
  await other.close();
});

let senders = 0;
/** A visitor from an address nobody else used in this file. */
const visitorOf = (studio: SiteHarness): SiteVisitorActor => {
  senders += 1;
  return { ...studio.visitor, sender: `sender-${String(senders)}` };
};

let addresses = 0;
type FormInput = z.input<typeof leadSubmitInput>;

const form = (change: Partial<FormInput> = {}): FormInput => {
  addresses += 1;
  return {
    form: 'contact' as const,
    name: 'Jana Vlček',
    email: `jana.${String(addresses)}@example.org`,
    phone: '+43 660 1234567',
    company: null,
    message: 'We would like a family session in spring.',
    preferredDate: null,
    pagePath: '/contact',
    campaign: null,
    hiddenField: '',
    filledInMs: 30_000,
    ...change,
  };
};

const submit = (studio: SiteHarness, input: FormInput, actor = visitorOf(studio)) =>
  run(studio.kernel.run(commands.lead.submit, input, actor));

const leadsWith = async (studio: SiteHarness, email: string) =>
  sql<{ id: string; suspect: boolean; status: string }>(
    'select id, suspect, status from leads where studio_id = $1 and email = $2',
    [studio.studioId, email],
  );

const eventsFor = async (leadId: string) =>
  sql<{ event_name: string }>(`select event_name from outbox where payload->>'leadId' = $1`, [
    leadId,
  ]);

describe('a visitor’s form', () => {
  it('becomes an enquiry that says where it came from, and the studio is told', async () => {
    await run(site.kernel.run(commands.lead.list, { view: 'new' }, site.owner));
    const sources = await run(site.kernel.run(commands.leadSource.list, {}, site.owner));
    const campaign = {
      source: sources.sources[0]?.name.toUpperCase() ?? 'GOOGLE',
      campaign: 'spring',
    };
    const input = form({ company: 'Hofer & Partner GmbH', campaign });
    expect(await submit(site, input)).toEqual({ received: true });

    const listed = await run(site.kernel.run(commands.lead.list, { view: 'new' }, site.staff));
    const lead = listed.leads.find((line) => line.email === input.email);
    expect(lead).toMatchObject({
      form: 'contact',
      status: 'new',
      suspect: false,
      name: 'Jana Vlček',
      companyName: 'Hofer & Partner GmbH',
      pagePath: '/contact',
      campaign,
      createdBy: 'visitor',
    });
    // `utm_source` named one of the studio's sources, whatever its capitals.
    expect(lead?.source?.name).toBe(sources.sources[0]?.name);
    expect(listed.counts.new).toBeGreaterThanOrEqual(1);
    expect((await eventsFor(lead?.id ?? '')).map((row) => row.event_name)).toEqual([
      'lead/received',
    ]);
    // A visitor leaves no trace in the studio's audit log.
    expect((await auditOf('lead.submit')).filter((row) => row.studio_id === site.studioId)).toEqual(
      [],
    );
  });

  it('stays in its own studio', async () => {
    const input = form();
    await submit(site, input);
    expect(await leadsWith(other, input.email)).toEqual([]);
    const otherList = await run(other.kernel.run(commands.lead.list, { view: 'new' }, other.owner));
    expect(otherList.leads.map((lead) => lead.email)).not.toContain(input.email);
  });

  it('is open to a visitor only: a person types an enquiry in instead', async () => {
    expect(await codeOf(site.kernel.run(commands.lead.submit, form(), site.owner))).toBe(
      'forbidden:visitors_only',
    );
  });

  it('is refused for an address that is not one, and a page that is not on the site', async () => {
    expect(
      await codeOf(site.kernel.run(commands.lead.submit, form({ email: 'jana' }), site.visitor)),
    ).toBe('invalid_input');
    expect(
      await codeOf(
        site.kernel.run(
          commands.lead.submit,
          form({ pagePath: 'https://x.example' }),
          site.visitor,
        ),
      ),
    ).toBe('invalid_input');
  });
});

describe('what the spam rules drop, on real rows', () => {
  it('answers a dropped form like any other, and keeps nothing of it', async () => {
    const cases = [
      form({ hiddenField: 'https://spam.example' }),
      form({ filledInMs: 900 }),
      form({ filledInMs: null }),
    ];
    for (const input of cases) {
      expect(await submit(site, input)).toEqual({ received: true });
      expect(await leadsWith(site, input.email)).toEqual([]);
    }
  });

  it('keeps one enquiry when the same address hands in two forms within ten minutes', async () => {
    const first = form();
    await submit(site, first);
    await submit(site, { ...first, form: 'waiting-list', preferredDate: '2027-03-01' });
    expect(await leadsWith(site, first.email)).toHaveLength(1);
    // The same person, written another way, is the same address.
    await submit(site, { ...first, email: first.email.toUpperCase() });
    expect(await leadsWith(site, first.email)).toHaveLength(1);
  });

  it('drops the eleventh form from one sender within an hour, and nobody else’s', async () => {
    const busy = visitorOf(site);
    const sent: string[] = [];
    for (let n = 0; n < 11; n += 1) {
      const input = form();
      sent.push(input.email);
      await submit(site, input, busy);
    }
    const kept = await sql<{ email: string }>(
      'select email from leads where studio_id = $1 and email = any($2)',
      [site.studioId, sent],
    );
    expect(kept).toHaveLength(10);
    expect(kept.map((row) => row.email)).not.toContain(sent[10]);
    const calm = form();
    await submit(site, calm);
    expect(await leadsWith(site, calm.email)).toHaveLength(1);
  });

  it('drops what the studio blocked, and lets it in again when the block is gone', async () => {
    const block = await run(
      site.kernel.run(
        commands.leadBlock.add,
        { kind: 'domain', value: '@Spam.Example' },
        site.owner,
      ),
    );
    expect(block).toMatchObject({ kind: 'domain', value: 'spam.example' });
    expect(
      await codeOf(
        site.kernel.run(
          commands.leadBlock.add,
          { kind: 'domain', value: 'spam.example' },
          site.owner,
        ),
      ),
    ).toBe('conflict:already_blocked');
    const blocked = form({ email: 'offer@mail.spam.example' });
    await submit(site, blocked);
    expect(await leadsWith(site, blocked.email)).toEqual([]);

    await run(site.kernel.run(commands.leadBlock.remove, { blockId: block.id }, site.owner));
    await submit(site, blocked);
    expect(await leadsWith(site, blocked.email)).toHaveLength(1);
  });

  it('keeps a suspect enquiry out of the new ones, wakes nobody, and a person can take it back', async () => {
    const input = form({ phone: '+43 9265758306', message: 'Cheap followers at www.spam.example' });
    await submit(site, input);
    const [row] = await leadsWith(site, input.email);
    expect(row?.suspect).toBe(true);
    expect(await eventsFor(row?.id ?? '')).toEqual([]);
    const lists = async () => {
      const [fresh, suspect] = await Promise.all(
        (['new', 'suspect'] as const).map((view) =>
          run(site.kernel.run(commands.lead.list, { view }, site.owner)),
        ),
      );
      return {
        fresh: fresh?.leads.map((lead) => lead.id) ?? [],
        suspect: suspect?.leads.map((lead) => lead.id) ?? [],
      };
    };
    const before = await lists();
    expect(before.fresh).not.toContain(row?.id);
    expect(before.suspect).toEqual([row?.id]);
    await run(
      site.kernel.run(
        commands.lead.setSuspect,
        { leadId: row?.id ?? '', suspect: false },
        site.staff,
      ),
    );
    expect((await lists()).fresh).toContain(row?.id);
  });
});

describe('the pipeline', () => {
  it('moves an enquiry along and puts it away, and a person can type one in', async () => {
    const added = await run(
      site.kernel.run(
        commands.lead.add,
        {
          name: 'Paul Gruber',
          email: 'paul@example.org',
          phone: null,
          companyName: null,
          leadSourceId: null,
          message: 'Rang about a wedding.',
        },
        site.staff,
      ),
    );
    expect(added).toMatchObject({ form: 'manual', status: 'new', createdBy: 'user' });
    const contacted = await run(
      site.kernel.run(
        commands.lead.setStatus,
        { leadId: added.id, status: 'contacted' },
        site.staff,
      ),
    );
    expect(contacted.status).toBe('contacted');
    const archived = await run(
      site.kernel.run(
        commands.lead.setStatus,
        { leadId: added.id, status: 'archived' },
        site.owner,
      ),
    );
    expect(archived.status).toBe('archived');
    // The assistant role reads and changes nothing.
    expect(
      await codeOf(
        site.kernel.run(
          commands.lead.setStatus,
          { leadId: added.id, status: 'new' },
          site.assistant,
        ),
      ),
    ).toBe('forbidden');
  });
});

describe('converting an enquiry', () => {
  it('makes a client linked to the company it named, and says so first', async () => {
    const input = form({ name: 'Eva Maria Huber', company: 'Hofer & Partner GmbH' });
    await submit(site, input);
    const [row] = await leadsWith(site, input.email);
    const leadId = row?.id ?? '';
    const check = await run(
      site.kernel.run(
        commands.lead.convertCheck,
        { leadId, companyName: 'Hofer & Partner GmbH' },
        site.owner,
      ),
    );
    expect(check).toEqual({
      client: { id: null, name: 'Eva Maria Huber', isNew: true },
      company: { id: null, name: 'Hofer & Partner GmbH', isNew: true },
    });
    // Looking changed nothing.
    expect(await leadsWith(site, input.email)).toMatchObject([{ status: 'new' }]);

    const converted = await run(
      site.kernel.run(
        commands.lead.convert,
        { leadId, companyName: 'Hofer & Partner GmbH' },
        site.owner,
      ),
    );
    expect(converted.client.isNew).toBe(true);
    expect(converted.company).toMatchObject({ name: 'Hofer & Partner GmbH', isNew: true });
    expect(converted.lead).toMatchObject({
      status: 'converted',
      client: { name: 'Eva Maria Huber' },
    });

    const client = await run(
      site.kernel.run(commands.client.get, { clientId: converted.client.id ?? '' }, site.owner),
    );
    expect(client.client).toMatchObject({
      firstName: 'Eva Maria',
      lastName: 'Huber',
      email: input.email,
      company: { name: 'Hofer & Partner GmbH' },
    });
    expect(client.leads.map((lead) => lead.id)).toEqual([leadId]);

    // Converted is final: the client is the record now.
    expect(
      await codeOf(
        site.kernel.run(commands.lead.convert, { leadId, companyName: null }, site.owner),
      ),
    ).toBe('conflict:lead_converted');
    expect(
      await codeOf(
        site.kernel.run(commands.lead.setStatus, { leadId, status: 'archived' }, site.owner),
      ),
    ).toBe('conflict:lead_converted');
  });

  it('links a second enquiry from the same person to the same client, and the same company by its name', async () => {
    const first = form({ name: 'Lena Berger', email: 'Lena.Berger+fotos@gmail.com' });
    await submit(site, first);
    const [firstRow] = await leadsWith(site, first.email);
    const made = await run(
      site.kernel.run(
        commands.lead.convert,
        { leadId: firstRow?.id ?? '', companyName: null },
        site.owner,
      ),
    );

    const again = await run(
      site.kernel.run(
        commands.lead.add,
        {
          name: 'Lena B.',
          email: 'lenaberger@googlemail.com',
          phone: null,
          companyName: 'hofer & partner gmbh',
          leadSourceId: null,
          message: null,
        },
        site.owner,
      ),
    );
    const converted = await run(
      site.kernel.run(
        commands.lead.convert,
        { leadId: again.id, companyName: ' hofer & partner gmbh ' },
        site.owner,
      ),
    );
    expect(converted.client).toEqual({ id: made.client.id, name: 'Lena Berger', isNew: false });
    // The firm made by the first conversion above, found by its name.
    expect(converted.company).toMatchObject({ name: 'Hofer & Partner GmbH', isNew: false });
  });
});

describe('telling the studio', () => {
  it('loads who to tell and what to say, without the message', async () => {
    const input = form();
    await submit(site, input);
    const [row] = await leadsWith(site, input.email);
    const notice = await run(
      site.kernel.run(commands.lead.notification, { leadId: row?.id ?? '' }, jobs(site)),
    );
    expect(notice).toMatchObject({
      form: 'contact',
      name: 'Jana Vlček',
      pagePath: '/contact',
      deliverable: true,
    });
    expect(notice.to.length).toBeGreaterThan(0);
    expect(JSON.stringify(notice)).not.toContain('family session');
    expect(
      await codeOf(
        site.kernel.run(commands.lead.notification, { leadId: row?.id ?? '' }, site.owner),
      ),
    ).toBe('forbidden');
  });
});
