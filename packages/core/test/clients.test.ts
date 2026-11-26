/**
 * Clients and companies through the commands and against Postgres (ADR 0046):
 * the keys that find one person twice, merging with undo, and importing a list.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { codeOf, sql } from './helpers.ts';
import { run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let other: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('clients-one');
  other = await createSiteHarness('clients-two');
});

afterAll(async () => {
  await site.close();
  await other.close();
});

const blank = {
  firstName: '',
  lastName: '',
  email: null,
  phone: null,
  street: null,
  postcode: null,
  city: null,
  country: null,
  companyId: null,
  leadSourceId: null,
  notes: null,
};

const add = (studio: SiteHarness, client: Record<string, unknown>) =>
  run(studio.kernel.run(commands.client.add, { ...blank, ...client }, studio.owner));

const company = (studio: SiteHarness, name: string) =>
  run(
    studio.kernel.run(
      commands.company.add,
      {
        name,
        vatId: 'ATU12345678',
        email: null,
        phone: null,
        street: null,
        postcode: null,
        city: null,
        country: null,
        notes: null,
      },
      studio.owner,
    ),
  );

const keysOf = async (clientId: string) =>
  (
    await sql<{ email_key: string | null; phone_key: string | null }>(
      'select email_key, phone_key from clients where id = $1',
      [clientId],
    )
  )[0];

describe('a client', () => {
  it('is written with the keys that find the same person spelt another way', async () => {
    const client = await add(site, {
      firstName: 'Anna',
      lastName: 'Beispiel',
      email: 'Anna.Beispiel+shoot@gmail.com',
      phone: '+43 660 1234567',
    });
    expect(client).toMatchObject({ name: 'Anna Beispiel', status: 'active', company: null });
    expect(await keysOf(client.id)).toEqual({
      email_key: 'annabeispiel@gmail.com',
      phone_key: '601234567',
    });
  });

  it('needs a name, a real address if any, and a company of its own studio', async () => {
    expect(await codeOf(site.kernel.run(commands.client.add, blank, site.owner))).toBe(
      'invalid_input',
    );
    expect(
      await codeOf(
        site.kernel.run(commands.client.add, { ...blank, lastName: 'X', email: 'x' }, site.owner),
      ),
    ).toBe('invalid_input');
    const theirs = await company(other, 'Someone Else GmbH');
    expect(
      await codeOf(
        site.kernel.run(
          commands.client.add,
          { ...blank, lastName: 'X', companyId: theirs.id },
          site.owner,
        ),
      ),
    ).toBe('not_found:company');
  });

  it('belongs to a company with others, is changed, removed and put back', async () => {
    const firm = await company(site, 'Hofer & Partner GmbH');
    const eva = await add(site, { firstName: 'Eva', lastName: 'Huber', companyId: firm.id });
    await add(site, { firstName: 'Paul', lastName: 'Gruber', companyId: firm.id });
    const shown = await run(
      site.kernel.run(commands.company.get, { companyId: firm.id }, site.staff),
    );
    expect(shown.people.map((person) => person.name).sort()).toEqual(['Eva Huber', 'Paul Gruber']);
    const listed = await run(site.kernel.run(commands.company.list, {}, site.assistant));
    expect(listed.companies.find((line) => line.id === firm.id)?.people).toBe(2);

    const changed = await run(
      site.kernel.run(
        commands.client.update,
        {
          clientId: eva.id,
          client: { ...blank, firstName: 'Eva', lastName: 'Huber-Lang', companyId: firm.id },
          status: 'inactive',
        },
        site.staff,
      ),
    );
    expect(changed).toMatchObject({
      name: 'Eva Huber-Lang',
      status: 'inactive',
      company: { name: firm.name },
    });

    await run(site.kernel.run(commands.client.remove, { clientId: eva.id }, site.staff));
    const afterRemoving = await run(site.kernel.run(commands.client.list, {}, site.owner));
    expect(afterRemoving.clients.map((c) => c.id)).not.toContain(eva.id);
    expect(afterRemoving.removed.map((c) => c.id)).toContain(eva.id);
    await run(site.kernel.run(commands.client.restore, { clientId: eva.id }, site.staff));
    const search = await run(
      site.kernel.run(commands.client.list, { search: 'huber-l' }, site.owner),
    );
    expect(search.clients.map((c) => c.id)).toEqual([eva.id]);
    // Another studio cannot see or reach the client at all.
    expect(
      await codeOf(other.kernel.run(commands.client.get, { clientId: eva.id }, other.owner)),
    ).toBe('not_found:client');
  });
});

describe('duplicates and merging', () => {
  it('finds one person twice, merges them, and the undo puts both back, keeping a later change', async () => {
    const kept = await add(site, {
      firstName: 'Kathi',
      lastName: 'Wimmer',
      email: 'kathi.wimmer@gmail.com',
      city: 'Graz',
    });
    const twin = await add(site, {
      firstName: 'Katharina',
      lastName: 'Wimmer',
      email: 'kathiwimmer+x@googlemail.com',
      phone: '0660 7654321',
      street: 'Hauptplatz 1',
      city: 'Graz',
      notes: 'Prefers mornings.',
    });
    const lead = await run(
      site.kernel.run(
        commands.lead.add,
        {
          name: 'Katharina Wimmer',
          email: 'kathiwimmer@gmail.com',
          phone: null,
          companyName: null,
          leadSourceId: null,
          message: null,
        },
        site.owner,
      ),
    );
    await run(
      site.kernel.run(commands.lead.convert, { leadId: lead.id, companyName: null }, site.owner),
    );

    const found = await run(site.kernel.run(commands.client.duplicates, {}, site.staff));
    const group = found.groups.find((g) => g.clients.some((c) => c.id === twin.id));
    expect(group?.score).toBe(96);
    expect(group?.reasons).toContain('same-email');

    // The one with an enquiry attached is kept, though the other is more complete.
    expect(group?.clients[0]?.id).toBe(kept.id);
    const survivorId = kept.id;
    const mergedId = twin.id;
    const merged = await run(
      site.kernel.run(commands.client.merge, { survivorId, mergedId }, site.staff),
    );
    expect(merged.survivor.phone).toBe('0660 7654321');
    expect(merged.survivor.notes).toBe('Prefers mornings.');
    const list = await run(site.kernel.run(commands.client.list, { search: 'wimmer' }, site.owner));
    expect(list.clients.map((c) => c.id)).toEqual([survivorId]);
    const shown = await run(
      site.kernel.run(commands.client.get, { clientId: survivorId }, site.owner),
    );
    expect(shown.leads.map((l) => l.id)).toEqual([lead.id]);
    expect(shown.merges.map((m) => m.id)).toEqual([merged.mergeId]);

    // A change made after the merge survives its undo.
    await run(
      site.kernel.run(
        commands.client.update,
        {
          clientId: survivorId,
          client: { ...blank, ...pick(merged.survivor), notes: 'Prefers afternoons now.' },
          status: 'active',
        },
        site.owner,
      ),
    );
    const undone = await run(
      site.kernel.run(commands.client.unmerge, { mergeId: merged.mergeId }, site.owner),
    );
    expect(undone.restored.id).toBe(mergedId);
    expect(undone.survivor.notes).toBe('Prefers afternoons now.');
    // What the merge filled in goes back; the twin has it again.
    expect(undone.survivor.phone).toBeNull();
    expect(undone.restored.phone).toBe('0660 7654321');
    const back = await run(site.kernel.run(commands.client.list, { search: 'wimmer' }, site.owner));
    expect(back.clients.map((c) => c.id).sort()).toEqual([kept.id, twin.id].sort());
    const leadOwner = await sql<{ client_id: string }>(
      'select client_id from leads where id = $1',
      [lead.id],
    );
    expect(leadOwner[0]?.client_id).toBe(kept.id);
    expect(
      await codeOf(
        site.kernel.run(commands.client.unmerge, { mergeId: merged.mergeId }, site.owner),
      ),
    ).toBe('not_found:merge');
  });

  it('cannot undo a merge that a later merge built on', async () => {
    const a = await add(site, { firstName: 'Max', lastName: 'Lechner', phone: '+43 664 1112223' });
    const b = await add(site, { firstName: 'Max', lastName: 'Lechner', phone: '0664 1112223' });
    const c = await add(site, { firstName: 'Max', lastName: 'Lechner', phone: '00436641112223' });
    const first = await run(
      site.kernel.run(commands.client.merge, { survivorId: a.id, mergedId: b.id }, site.owner),
    );
    await run(
      site.kernel.run(commands.client.merge, { survivorId: a.id, mergedId: c.id }, site.owner),
    );
    expect(
      await codeOf(
        site.kernel.run(commands.client.unmerge, { mergeId: first.mergeId }, site.owner),
      ),
    ).toBe('conflict:later_merge');
    expect(
      await codeOf(
        site.kernel.run(commands.client.merge, { survivorId: a.id, mergedId: b.id }, site.owner),
      ),
    ).toBe('not_found:client');
  });
});

const pick = (client: {
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  street: string | null;
  postcode: string | null;
  city: string | null;
  country: string | null;
}) => ({
  firstName: client.firstName,
  lastName: client.lastName,
  email: client.email,
  phone: client.phone,
  street: client.street,
  postcode: client.postcode,
  city: client.city,
  country: client.country,
});

describe('importing a list', () => {
  const rows = [
    {
      firstName: 'Sophie',
      lastName: 'Bauer',
      email: 'sophie@example.org',
      company: 'Atelier Licht OG',
      vatId: 'ATU99999999',
    },
    { fullName: 'Lukas Steiner', phone: '+43 676 5554443', city: 'Linz' },
    // The same person as the row above, with the number written another way.
    { fullName: 'L. Steiner', phone: '0676 5554443' },
    { firstName: 'Anna', lastName: 'Beispiel', email: 'annabeispiel@gmail.com' },
    { email: 'nobody@example.org' },
    { lastName: 'Kaputt', email: 'not-an-address' },
    { firstName: 'Mia', lastName: 'Bauer', company: 'atelier licht og' },
  ];

  it('says what it would do first, then adds only the people the studio does not have', async () => {
    const check = await run(site.kernel.run(commands.client.importCheck, { rows }, site.owner));
    expect(check.counts).toEqual({ add: 3, known: 2, unreadable: 2 });
    expect(check.rows.map((row) => [row.line, row.state])).toEqual([
      [2, 'new'],
      [3, 'new'],
      [4, 'repeated'],
      [5, 'known'],
      [6, 'no-name'],
      [7, 'email-invalid'],
      [8, 'new'],
    ]);
    expect(check.rows[3]?.known?.name).toBe('Anna Beispiel');
    // Looking wrote nothing.
    expect(
      await sql('select 1 from clients where studio_id = $1 and last_name = $2', [
        site.studioId,
        'Steiner',
      ]),
    ).toEqual([]);

    const imported = await run(site.kernel.run(commands.client.import, { rows }, site.owner));
    expect(imported.counts).toEqual(check.counts);
    const bauers = await run(
      site.kernel.run(commands.client.list, { search: 'bauer' }, site.owner),
    );
    expect(bauers.clients.map((c) => [c.name, c.company?.name])).toEqual(
      expect.arrayContaining([
        ['Sophie Bauer', 'Atelier Licht OG'],
        ['Mia Bauer', 'Atelier Licht OG'],
      ]),
    );
    const firms = await run(site.kernel.run(commands.company.list, {}, site.owner));
    expect(firms.companies.filter((f) => f.name.toLowerCase() === 'atelier licht og')).toHaveLength(
      1,
    );

    // Importing the same file again adds nobody it can recognise. A row with neither an
    // address nor a number is told apart by nothing, so it would come again (ADR 0046).
    const again = await run(site.kernel.run(commands.client.importCheck, { rows }, site.owner));
    expect(again.counts.add).toBe(1);
    expect(again.rows.filter((row) => row.state === 'new').map((row) => row.name)).toEqual([
      'Mia Bauer',
    ]);

    // Taken back as a whole, except a client something now refers to.
    const steiner = (
      await run(site.kernel.run(commands.client.list, { search: 'steiner' }, site.owner))
    ).clients[0];
    const enquiry = await run(
      site.kernel.run(
        commands.lead.add,
        {
          name: 'Lukas Steiner',
          email: 'lukas@example.org',
          phone: null,
          companyName: null,
          leadSourceId: null,
          message: null,
        },
        site.owner,
      ),
    );
    await sql('update leads set status = $1, client_id = $2, converted_at = now() where id = $3', [
      'converted',
      steiner?.id,
      enquiry.id,
    ]);
    const undone = await run(
      site.kernel.run(commands.client.importUndo, { importId: imported.importId }, site.owner),
    );
    expect(undone).toEqual({ removed: 2, kept: 1 });
    const left = await run(site.kernel.run(commands.client.list, { search: 'bauer' }, site.owner));
    expect(left.clients.map((c) => c.name)).not.toContain('Sophie Bauer');
    expect(
      await codeOf(
        site.kernel.run(commands.client.importUndo, { importId: imported.importId }, site.owner),
      ),
    ).toBe('not_found:client_import');
  });

  it('is the owner’s alone, and keeps no row of the file in the audit log', async () => {
    expect(await codeOf(site.kernel.run(commands.client.import, { rows }, site.staff))).toBe(
      'forbidden',
    );
    const entries = await sql<{ detail: unknown }>(
      `select detail from audit_log where studio_id = $1 and action = 'client.import'`,
      [site.studioId],
    );
    expect(entries.length).toBeGreaterThan(0);
    expect(JSON.stringify(entries)).not.toContain('Sophie');
  });
});
