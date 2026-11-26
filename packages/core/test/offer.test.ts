/**
 * What a studio offers, the ledger of model calls, and the preview link of a
 * site, through the commands and against Postgres.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PLATFORM_BUDGET_MICRO_USD } from '../src/ai/domain/budget.ts';
import { commands } from '../src/commands.ts';
import { PREVIEW_DAYS } from '../src/site/commands/whole-site.ts';
import { codeOf, sql } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, document, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let other: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('offer-one');
  other = await createSiteHarness('offer-two');
});

afterAll(async () => {
  await site.close();
  await other.close();
});

describe('what a studio offers', () => {
  const family = {
    name: '  Familienshooting ',
    description: 'Eine Stunde im Studio.',
    price: { kind: 'fixed' as const, amountMinor: 29000, currency: 'eur' },
  };

  it('is a list with a price where the studio states one, and without where it does not', async () => {
    const added = await run(site.kernel.run(commands.service.add, family, site.owner));
    expect(added).toMatchObject({
      name: 'Familienshooting',
      description: 'Eine Stunde im Studio.',
      price: { kind: 'fixed', amountMinor: 29000, currency: 'EUR' },
      fromOldSite: false,
    });
    await run(
      site.kernel.run(
        commands.service.add,
        { name: 'Business-Porträt', description: '', price: null },
        site.staff,
      ),
    );
    const listed = await run(site.kernel.run(commands.service.list, {}, site.assistant));
    expect(listed.currency).toBe('EUR');
    expect(
      listed.services.map(({ name, description, price }) => [name, description, price]),
    ).toEqual([
      [
        'Familienshooting',
        'Eine Stunde im Studio.',
        { kind: 'fixed', amountMinor: 29000, currency: 'EUR' },
      ],
      ['Business-Porträt', null, null],
    ]);
  });

  it('refuses a price of nothing, a currency that does not exist, and a service without a name', async () => {
    const attempt = (change: Record<string, unknown>) =>
      codeOf(site.kernel.run(commands.service.add, { ...family, ...change }, site.owner));
    expect(await attempt({ price: { ...family.price, amountMinor: 0 } })).toBe('invalid_input');
    expect(await attempt({ price: { ...family.price, amountMinor: 290.5 } })).toBe('invalid_input');
    expect(await attempt({ price: { ...family.price, currency: 'XXQ' } })).toBe('invalid_input');
    expect(await attempt({ price: { ...family.price, kind: 'about' } })).toBe('invalid_input');
    expect(await attempt({ name: '   ' })).toBe('invalid_input');
    expect(await attempt({ secret: true })).toBe('invalid_input');
  });

  it('can be changed, taken off the list and put back', async () => {
    const added = await run(
      site.kernel.run(
        commands.service.add,
        { name: 'Paare', description: null, price: null },
        site.owner,
      ),
    );
    const changed = await run(
      site.kernel.run(
        commands.service.update,
        {
          serviceId: added.id,
          name: 'Paarshooting',
          description: 'Zu zweit.',
          price: { kind: 'from', amountMinor: 19000, currency: 'EUR' },
        },
        site.staff,
      ),
    );
    expect(changed).toMatchObject({
      name: 'Paarshooting',
      price: { kind: 'from', amountMinor: 19000 },
    });

    await run(site.kernel.run(commands.service.remove, { serviceId: added.id }, site.owner));
    const afterRemoval = await run(site.kernel.run(commands.service.list, {}, site.owner));
    expect(afterRemoval.services.map((service) => service.id)).not.toContain(added.id);
    expect(afterRemoval.removed.map((service) => service.id)).toContain(added.id);
    expect(
      await codeOf(
        site.kernel.run(
          commands.service.update,
          { serviceId: added.id, name: 'x', description: null, price: null },
          site.owner,
        ),
      ),
    ).toBe('not_found:service');

    await run(site.kernel.run(commands.service.restore, { serviceId: added.id }, site.owner));
    const back = await run(site.kernel.run(commands.service.list, {}, site.owner));
    expect(back.services.map((service) => service.id)).toContain(added.id);
  });

  it('is for the people who run the studio: the assistant role reads, nobody outside does anything', async () => {
    const [first] = (await run(site.kernel.run(commands.service.list, {}, site.owner))).services;
    const serviceId = first?.id ?? '';
    expect(await codeOf(site.kernel.run(commands.service.add, family, site.assistant))).toBe(
      'forbidden',
    );
    expect(
      await codeOf(site.kernel.run(commands.service.remove, { serviceId }, site.assistant)),
    ).toBe('forbidden');
    expect(await codeOf(site.kernel.run(commands.service.list, {}, site.visitor))).toBe(
      'forbidden',
    );
    expect(
      await codeOf(other.kernel.run(commands.service.remove, { serviceId }, other.owner)),
    ).toBe('not_found:service');
    expect((await run(other.kernel.run(commands.service.list, {}, other.owner))).services).toEqual(
      [],
    );
  });
});

describe('the ledger of model calls', () => {
  const call = (costMicroUsd: number, outcome: 'ok' | 'refused' = 'ok') => ({
    purpose: 'onboarding.extract-services',
    payer: 'platform' as const,
    model: 'claude-opus-5-5',
    inputTokens: 30_000,
    outputTokens: 2_000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costMicroUsd,
    latencyMs: 4200,
    outcome,
  });

  it('adds up what the platform spent on a studio, and says when its budget is used up', async () => {
    const first = await run(site.kernel.run(commands.ai.recordUsage, call(160_000), jobs(site)));
    expect(first).toEqual({
      spentMicroUsd: 160_000,
      limitMicroUsd: PLATFORM_BUDGET_MICRO_USD,
      left: true,
    });
    // A call that was refused cost something too, and is written down all the same.
    await run(site.kernel.run(commands.ai.recordUsage, call(40_000, 'refused'), jobs(site)));
    const last = await run(
      site.kernel.run(commands.ai.recordUsage, call(PLATFORM_BUDGET_MICRO_USD), jobs(site)),
    );
    expect(last.left).toBe(false);
    expect(await run(site.kernel.run(commands.ai.budget, {}, jobs(site)))).toMatchObject({
      spentMicroUsd: 200_000 + PLATFORM_BUDGET_MICRO_USD,
      left: false,
    });
    // Another studio's budget is its own.
    expect(await run(other.kernel.run(commands.ai.budget, {}, jobs(other)))).toMatchObject({
      spentMicroUsd: 0,
      left: true,
    });
  });

  it('does not count what a studio paid for itself against the platform’s budget', async () => {
    const before = await run(other.kernel.run(commands.ai.budget, {}, jobs(other)));
    await run(
      other.kernel.run(commands.ai.recordUsage, { ...call(900_000), payer: 'studio' }, jobs(other)),
    );
    expect(await run(other.kernel.run(commands.ai.budget, {}, jobs(other)))).toEqual(before);
  });

  it('is written by the jobs app only, and only with a purpose that has a name', async () => {
    expect(await codeOf(site.kernel.run(commands.ai.recordUsage, call(1), site.owner))).toBe(
      'forbidden',
    );
    expect(await codeOf(site.kernel.run(commands.ai.budget, {}, site.owner))).toBe('forbidden');
    expect(
      await codeOf(
        site.kernel.run(
          commands.ai.recordUsage,
          { ...call(1), purpose: 'Just Asking' },
          jobs(site),
        ),
      ),
    ).toBe('invalid_input');
    expect(
      await codeOf(
        site.kernel.run(commands.ai.recordUsage, { ...call(1), costMicroUsd: -1 }, jobs(site)),
      ),
    ).toBe('invalid_input');
  });
});

describe('the preview link of a site', () => {
  const HOUR = 60 * 60 * 1000;
  const T0 = new Date('2026-11-15T10:00:00Z');
  let studio: SiteHarness;

  beforeAll(async () => {
    studio = await createSiteHarness('preview-one');
    // One page that is live in its first version and has a newer draft, and one that was never published.
    const home = await run(
      studio.kernel.run(
        commands.page.create,
        { locale: 'de', path: '/', navOrder: null, document: document('Erste Fassung') },
        studio.owner,
      ),
    );
    const asked = await studio.kernel.run(
      commands.page.publish,
      { pageId: home.id, version: 1 },
      studio.owner,
    );
    if (asked.status !== 'proposed') throw new Error('Publishing must be a proposal.');
    await studio.kernel.approve(asked.proposal.id, studio.owner);
    await run(
      studio.kernel.run(
        commands.page.saveDraft,
        { pageId: home.id, baseVersion: 1, document: document('Zweite Fassung') },
        studio.owner,
      ),
    );
    await run(
      studio.kernel.run(
        commands.page.create,
        { locale: 'de', path: '/preise', navOrder: 1, document: document('Preise') },
        studio.owner,
      ),
    );
  });

  afterAll(async () => {
    await studio.close();
  });

  const link = (at: Date = T0) =>
    run(studio.kernelAt(at).run(commands.site.previewLink, {}, studio.owner));
  const preview = (path: string, token: string, at: Date = T0) =>
    studio.kernelAt(at).run(commands.site.previewPage, { path, token }, studio.visitor);

  it('shows its holder the newest versions, where the public sees the live ones', async () => {
    const { host, token, expiresAt } = await link();
    expect(host).toBe(studio.host);
    expect(new Date(expiresAt).getTime()).toBe(T0.getTime() + PREVIEW_DAYS * 24 * HOUR);

    const live = await run(
      studio.kernel.run(commands.site.viewPage, { path: '/' }, studio.visitor),
    );
    expect(live.page?.title).toBe('Erste Fassung');
    expect(live.site.menu).toEqual([]);

    const drafted = await run(preview('/', token));
    expect(drafted.page?.title).toBe('Zweite Fassung');
    // The menu of a preview leads to pages that are not public yet.
    expect(drafted.site.menu.map((entry) => entry.path)).toEqual(['/preise']);
    expect((await run(preview('/preise', token))).page?.title).toBe('Preise');
    expect((await run(preview('/gibt-es-nicht', token))).page).toBeNull();
  });

  it('opens nothing without the secret, with a wrong one, or for another studio', async () => {
    const { token } = await link();
    expect(await codeOf(preview('/', ''))).toBe('not_found:preview');
    expect(await codeOf(preview('/', `${token}x`))).toBe('not_found:preview');
    expect(await codeOf(preview('/', token.slice(0, -1)))).toBe('not_found:preview');
    expect(
      await codeOf(
        other.kernel.run(commands.site.previewPage, { path: '/', token }, other.visitor),
      ),
    ).toBe('not_found:preview');
  });

  it('ends after a week, and a new link ends the one before it', async () => {
    const first = await link();
    expect(
      (await run(preview('/', first.token, new Date(T0.getTime() + 6 * 24 * HOUR)))).page,
    ).not.toBeNull();
    expect(
      await codeOf(preview('/', first.token, new Date(T0.getTime() + PREVIEW_DAYS * 24 * HOUR))),
    ).toBe('not_found:preview');
    const second = await link();
    expect(second.token).not.toBe(first.token);
    expect(await codeOf(preview('/', first.token))).toBe('not_found:preview');
    expect((await run(preview('/', second.token))).page).not.toBeNull();
  });

  it('keeps only a hash of the secret, and writes the secret nowhere', async () => {
    const { token } = await link();
    await run(preview('/', token));
    const [settings] = await sql<{ preview_token_hash: string }>(
      `select preview_token_hash from site_settings where studio_id = $1`,
      [studio.studioId],
    );
    expect(settings?.preview_token_hash).toMatch(/^[a-f0-9]{64}$/);
    for (const table of ['audit_log', 'outbox', 'proposals', 'site_settings']) {
      const rows = await sql<{ row: string }>(`select t::text as row from ${table} t`, []);
      expect(
        rows.some(({ row }) => row.includes(token)),
        table,
      ).toBe(false);
    }
  });

  it('is made by the people who work on the site', async () => {
    expect(await codeOf(studio.kernel.run(commands.site.previewLink, {}, studio.assistant))).toBe(
      'forbidden',
    );
    expect(await codeOf(studio.kernel.run(commands.site.previewLink, {}, studio.visitor))).toBe(
      'forbidden',
    );
    expect((await studio.kernel.run(commands.site.previewLink, {}, studio.staff)).status).toBe(
      'done',
    );
  });
});
