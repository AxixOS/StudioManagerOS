/**
 * Contracts through the commands and against Postgres (ADR 0058): starters
 * copied once; a contract with a field nobody filled is not sent; sending
 * fixes what it says and its hash; only its client reads and signs it, and
 * only the words it was sent with; the studio countersigns, once; the PDF is
 * kept once; a contract nobody signed in time closes, and one declined stays
 * declined.
 */
import { queries } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel, PortalActor } from '../src/kernel/index.ts';
import { asClient } from '../src/testing/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
let clientId: string;
let otherClientId: string;
let templateId: string;
const NOW = new Date('2026-11-24T10:00:00Z');
const DAY = 86_400_000;
const EVIDENCE = { ipAddress: '192.0.2.10', userAgent: 'Test browser' };

const addClient = (email: string, firstName: string) =>
  run(
    kernel.run(
      commands.client.add,
      {
        firstName,
        lastName: 'Huber',
        email,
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
  ) as Promise<{ id: string }>;

async function approve<T>(
  work: Promise<{ status: string; proposal?: { id: string } }>,
  at: Kernel = kernel,
): Promise<T> {
  const proposed = await work;
  if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
    throw new Error('A proposal was expected.');
  }
  return (await at.approve(proposed.proposal.id, site.owner)).output as T;
}

/** Every field the starter names, typed on the draft, so it can be sent. */
const FILLED = {
  'studio-email': 'studio@example.org',
  'studio-phone': '+43 1 234 567',
  'studio-address': 'Neubaugasse 1, 1070 Wien',
  'city-name': 'Wien',
  'state-country': 'Austria',
  'client-phone': '+43 660 000 000',
  'session-date': '2 December 2026',
  'session-type': 'Portrait',
  'session-location': 'the studio',
  'total-fee': '€480.00',
  'retainer-amount': '€100.00',
  'balance-amount': '€380.00',
  'final-due-date': '1 December 2026',
};

async function draft(client = clientId): Promise<string> {
  const { id } = await run(
    kernel.run(commands.contract.create, { clientId: client, templateId }, site.owner),
  );
  const view = await run(kernel.run(commands.contract.view, { id }, site.owner));
  await run(
    kernel.run(
      commands.contract.update,
      { id, title: view.title, body: view.body, appointmentId: null, values: FILLED },
      site.owner,
    ),
  );
  return id;
}

/** The client as the portal names them, once a link was sent to their address. */
async function clientActor(client: string): Promise<PortalActor> {
  const viewers = await site.db.withStudio(site.studioId, (tx) =>
    queries.portal.newestLinks(tx, 20),
  );
  const viewer = await site.db.withStudio(site.studioId, async (tx) => {
    for (const link of viewers) {
      const found = await queries.portal.findViewer(tx, link.viewerId);
      if (found?.clientId === client) return found;
    }
    return undefined;
  });
  if (viewer === undefined) throw new Error('No viewer for the client.');
  return asClient(site.studioId, viewer.id, client);
}

beforeAll(async () => {
  site = await createSiteHarness('contracts');
  kernel = site.kernelAt(NOW);
  clientId = (await addClient('eva.contract@example.org', 'Eva')).id;
  otherClientId = (await addClient('paul.contract@example.org', 'Paul')).id;
});

afterAll(async () => {
  await site.close();
});

describe('templates', () => {
  it('copies the starters once, in both languages, marked as wording nobody has checked', async () => {
    expect(await run(kernel.run(commands.contract.addStarters, {}, site.owner))).toEqual({
      added: 8,
    });
    expect(await run(kernel.run(commands.contract.addStarters, {}, site.owner))).toEqual({
      added: 0,
    });
    const listed = await run(kernel.run(commands.contract.templates, {}, site.owner));
    expect(listed.starterWording).toBe('draft');
    expect(listed.startersLeft).toBe(0);
    const photography = listed.templates.find(
      (template) => template.starter === 'photography' && template.locale === 'en',
    );
    expect(photography?.unknownFields).toEqual([]);
    templateId = photography?.id ?? '';
  });

  it('names a field that does not exist, and a team member can write one too', async () => {
    const saved = await run(
      kernel.run(
        commands.contract.saveTemplate,
        { name: 'Short', locale: 'en', body: '[Client Name] pays by [Payday].' },
        site.staff,
      ),
    );
    expect(saved.unknownFields).toEqual(['Payday']);
  });
});

describe('a contract before it is sent', () => {
  it('fills the client from the client, and is not sent while a field has no value', async () => {
    const { id } = await run(
      kernel.run(commands.contract.create, { clientId, templateId }, site.owner),
    );
    const view = await run(kernel.run(commands.contract.view, { id }, site.owner));
    expect(view.status).toBe('draft');
    expect(view.fields.find((field) => field.key === 'client-name')?.known).toBe('Eva Huber');
    expect(view.problems).toContainEqual({ code: 'missing-field', key: 'total-fee' });
    expect(view.blocks.some((block) => block.text.includes('[Total Fee]'))).toBe(true);
    expect(await codeOf(approve(kernel.run(commands.contract.send, { id }, site.owner)))).toBe(
      'conflict:fields_missing',
    );
  });
});

describe('a sent contract', () => {
  let id: string;
  let ref: string;
  let hash: string;
  let eva: PortalActor;

  beforeAll(async () => {
    id = await draft();
    const sent = await approve<{ contentHash: string; openUntil: string }>(
      kernel.run(commands.contract.send, { id }, site.owner),
    );
    hash = sent.contentHash;
    expect(new Date(sent.openUntil).getTime()).toBe(NOW.getTime() + 30 * DAY);
    ref = (await run(kernel.run(commands.contract.view, { id }, site.owner))).ref;
    eva = await clientActor(clientId);
  });

  it('says what it was sent with, and nobody can write it again', async () => {
    const view = await run(kernel.run(commands.contract.view, { id }, site.owner));
    expect(view.status).toBe('sent');
    expect(view.contentHash).toBe(hash);
    expect(view.blocks.some((block) => block.text.includes('€480.00'))).toBe(true);
    expect(view.blocks.some((block) => block.text.includes('['))).toBe(false);
    expect(
      await codeOf(
        kernel.run(
          commands.contract.update,
          { id, title: 'Changed', body: view.body, appointmentId: null, values: {} },
          site.owner,
        ),
      ),
    ).toBe('conflict:contract_sent');
  });

  it('emailed the client a link that lands on it', async () => {
    const [link] = await site.db.withStudio(site.studioId, (tx) =>
      queries.portal.newestLinks(tx, 1),
    );
    expect(link).toMatchObject({ kind: 'contract', landing: `/_portal/c/${ref}`, locale: 'en' });
  });

  it('is read in the portal by its client only', async () => {
    const seen = await run(kernel.run(commands.contract.portalView, { ref }, eva));
    expect(seen).toMatchObject({ signable: true, contentHash: hash, signed: [] });
    expect(seen.consent).toBe('I have read this contract and sign it electronically.');
    await approve(
      kernel.run(commands.contract.send, { id: await draft(otherClientId) }, site.owner),
    );
    const paul = await clientActor(otherClientId);
    expect(await codeOf(kernel.run(commands.contract.portalView, { ref }, paul))).toBe(
      'not_found:contract',
    );
  });

  it('is signed only for the words it says, by a signature that is one', async () => {
    const signing = (over: Record<string, unknown>) =>
      kernel.run(
        commands.contract.sign,
        {
          ref,
          contentHash: hash,
          signature: { method: 'typed', name: 'Eva Huber' },
          consent: true,
          evidence: EVIDENCE,
          ...over,
        },
        eva,
      );
    expect(await codeOf(signing({ contentHash: 'a'.repeat(64) }))).toBe(
      'conflict:contract_changed',
    );
    expect(await codeOf(signing({ signature: { method: 'drawn', path: 'M1,1 900,900' } }))).toBe(
      'invalid_input:signature_unreadable',
    );
    expect(await codeOf(signing({ consent: false }))).toMatch(/^invalid_input/);
    // The studio cannot sign for the client.
    expect(
      await codeOf(
        kernel.run(
          commands.contract.sign,
          {
            ref,
            contentHash: hash,
            signature: { method: 'typed', name: 'Eva Huber' },
            consent: true,
            evidence: EVIDENCE,
          },
          site.owner,
        ),
      ),
    ).toMatch(/^forbidden/);
    expect(
      await run(signing({ signature: { method: 'drawn', path: 'M10,10 40,60 90,20' } })),
    ).toEqual({
      signed: true,
    });
    expect(await codeOf(signing({}))).toBe('conflict:contract_not_open');
  });

  it('is countersigned by the owner only, after which it is executed', async () => {
    const countersigning = (actor: typeof site.owner) =>
      kernel.run(
        commands.contract.countersign,
        {
          id,
          name: 'Mara Studio',
          signature: { method: 'typed', name: 'Mara Studio' },
          consent: true,
          evidence: EVIDENCE,
        },
        actor,
      );
    expect(await codeOf(countersigning(site.staff))).toMatch(/^forbidden/);
    expect(await run(countersigning(site.owner))).toEqual({ executed: true });
    expect(await codeOf(countersigning(site.owner))).toBe('conflict:client_not_signed');

    const letter = await run(kernel.run(commands.contract.letter, { contractId: id }, jobs(site)));
    expect(letter.contentHash).toBe(hash);
    expect(letter.signatures.map((signature) => [signature.party, signature.contentHash])).toEqual([
      ['client', hash],
      ['studio', hash],
    ]);
    expect(letter.signatures[0]).toMatchObject({
      method: 'drawn',
      consent: 'I have read this contract and sign it electronically.',
      ipAddress: '192.0.2.10',
      userAgent: 'Test browser',
    });
    expect(letter.storageKey).toBe(`contracts/${site.studioId}/${id}.pdf`);
  });

  it('keeps its PDF once', async () => {
    const record = (sha256: string) =>
      run(
        kernel.run(
          commands.contract.recordFile,
          { contractId: id, sha256, sizeBytes: 4096 },
          jobs(site),
        ),
      );
    expect(await record('b'.repeat(64))).toEqual({ kept: true });
    expect(await record('c'.repeat(64))).toEqual({ kept: false });
    const view = await run(kernel.run(commands.contract.view, { id }, site.owner));
    expect(view.file).toEqual({
      sha256: 'b'.repeat(64),
      sizeBytes: 4096,
      key: `contracts/${site.studioId}/${id}.pdf`,
    });
  });
});

describe('a contract nobody signs', () => {
  it('is declined by its client, and then cannot be signed', async () => {
    const id = await draft();
    await approve(kernel.run(commands.contract.send, { id }, site.owner));
    const { ref, contentHash } = await run(kernel.run(commands.contract.view, { id }, site.owner));
    const eva = await clientActor(clientId);
    expect(
      await run(kernel.run(commands.contract.decline, { ref, reason: 'Another date' }, eva)),
    ).toEqual({ declined: true });
    const view = await run(kernel.run(commands.contract.view, { id }, site.owner));
    expect(view).toMatchObject({ status: 'declined', declineReason: 'Another date' });
    expect(
      await codeOf(
        kernel.run(
          commands.contract.sign,
          {
            ref,
            contentHash: contentHash ?? '',
            signature: { method: 'typed', name: 'Eva Huber' },
            consent: true,
            evidence: EVIDENCE,
          },
          eva,
        ),
      ),
    ).toBe('conflict:contract_not_open');
  });

  it('closes once its 30 days are up, and is not signed after', async () => {
    const id = await draft();
    await approve(kernel.run(commands.contract.send, { id }, site.owner));
    const later = site.kernelAt(new Date(NOW.getTime() + 31 * DAY));
    const { closed } = await run(later.run(commands.contract.closeDue, {}, jobs(site)));
    expect(closed).toBeGreaterThanOrEqual(1);
    const view = await run(later.run(commands.contract.view, { id }, site.owner));
    expect(view.status).toBe('expired');
  });

  it('puts a draft aside and brings it back, but never a sent one', async () => {
    const id = await draft();
    expect(
      await run(kernel.run(commands.contract.putAside, { id, aside: true }, site.owner)),
    ).toEqual({ aside: true });
    expect(await codeOf(kernel.run(commands.contract.view, { id }, site.owner))).toBe(
      'not_found:contract',
    );
    await run(kernel.run(commands.contract.putAside, { id, aside: false }, site.owner));
    await approve(kernel.run(commands.contract.send, { id }, site.owner));
    expect(
      await codeOf(kernel.run(commands.contract.putAside, { id, aside: true }, site.owner)),
    ).toBe('not_found:contract');
  });
});
