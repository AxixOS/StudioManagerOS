/**
 * The draft an onboarding run ends with, through the commands and against
 * Postgres (ADR 0036): drafts nobody can see, the studio's services seeded
 * once, and nothing public until a person approves publishing the site.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { codeOf, sql } from './helpers.ts';
import { jobs, readyPhoto, run } from './media-helpers.ts';
import type { Extraction } from '../src/onboarding/domain/index.ts';
import { freshStudio, honest, runWithPages, statusOf } from './onboarding-helpers.ts';
import type { SiteHarness } from './site-helpers.ts';

let other: SiteHarness;
const fresh = freshStudio;

beforeAll(async () => {
  other = await fresh();
});

afterAll(async () => {
  await other.close();
});

describe('the draft', () => {
  const composeInput = (runId: string, change: Record<string, unknown> = {}) => ({
    runId,
    copy: null,
    noCopyBecause: null,
    rating: null,
    pictureIds: [] as string[],
    palette: null,
    ...change,
  });

  async function ready(
    studio: SiteHarness,
    change: Record<string, unknown> = {},
    extraction: Extraction = honest,
  ) {
    const started = await runWithPages(studio);
    await run(
      studio.kernel.run(
        commands.onboarding.keepFacts,
        { runId: started.id, extraction },
        jobs(studio),
      ),
    );
    const composed = await run(
      studio.kernel.run(
        commands.onboarding.compose,
        composeInput(started.id, change) as never,
        jobs(studio),
      ),
    );
    return { started, composed };
  }

  it('is three pages nobody can see yet, with the site’s services and its one stated price', async () => {
    const studio = await fresh();
    const { composed } = await ready(studio);
    expect(composed.pages).toEqual([
      { path: '/', title: 'Startseite' },
      { path: '/preise', title: 'Preise' },
      { path: '/kontakt', title: 'Kontakt' },
    ]);

    // Not public: the visitor's read finds no page at any of the three addresses.
    for (const { path } of composed.pages) {
      const seen = await run(studio.kernel.run(commands.site.viewPage, { path }, studio.visitor));
      expect(seen.page, path).toBeNull();
    }
    const listed = await run(studio.kernel.run(commands.page.list, {}, studio.owner));
    expect(listed.pages.map((page) => [page.path, page.publishedVersion])).toEqual([
      ['/', null],
      ['/kontakt', null],
      ['/preise', null],
    ]);

    const amounts = await sql<{ blocks: unknown }>(
      `select v.blocks from page_versions v join pages p on p.id = v.page_id where p.studio_id = $1`,
      [studio.studioId],
    );
    expect(JSON.stringify(amounts).match(/"amountMinor":\d+/g)).toEqual(['"amountMinor":29000']);

    const { run: seen } = await statusOf(studio);
    expect(seen).toMatchObject({
      status: 'ready',
      summary: {
        pagesRead: 2,
        services: 2,
        prices: 1,
        pictures: 0,
        leftOut: 0,
        copyWritten: false,
      },
    });
    expect(seen?.feed.slice(-2).map((entry) => entry.line)).toEqual([
      { code: 'copy', facts: { written: false, reason: 'refused' } },
      { code: 'draft', facts: { pages: 3, services: 2 } },
    ]);
    await studio.close();
  });

  it('seeds the studio’s services once, with a price only where the site states exactly one', async () => {
    const studio = await fresh();
    await ready(studio);
    const { services } = await run(studio.kernel.run(commands.service.list, {}, studio.owner));
    expect(services.map(({ name, price, fromOldSite }) => ({ name, price, fromOldSite }))).toEqual([
      {
        name: 'Familienshooting',
        price: { kind: 'fixed', amountMinor: 29000, currency: 'EUR' },
        fromOldSite: true,
      },
      { name: 'Business-Porträt', price: null, fromOldSite: true },
    ]);
    const { sources } = await run(studio.kernel.run(commands.leadSource.list, {}, studio.owner));
    expect(sources.map((source) => source.name)).toEqual([
      'Google',
      'Instagram',
      'Empfehlung',
      'Website',
    ]);
    await studio.close();
  });

  it('does not make a price for a variant the service’s own price', async () => {
    const studio = await fresh();
    // The model files "ab 1.890 Euro" under Business-Porträt and calls it that. The line says "für Teams".
    const withTeams: Extraction = {
      ...honest,
      services: honest.services.map((service) =>
        service.name === 'Business-Porträt'
          ? {
              ...service,
              prices: [
                {
                  label: 'Business-Porträt',
                  amountMinor: 189000,
                  currency: 'EUR' as const,
                  quote: 'ab 1.890 Euro',
                },
              ],
            }
          : service,
      ),
    };
    await ready(studio, {}, withTeams);

    // On the price page it stands as the site states it: for teams, and as a lowest price.
    const drafts = await sql<{ blocks: unknown }>(
      `select v.blocks from page_versions v join pages p on p.id = v.page_id
        where p.studio_id = $1 and p.path = '/preise'`,
      [studio.studioId],
    );
    expect(JSON.stringify(drafts)).toContain(
      '{"name":"Business-Porträt für Teams","pricing":{"kind":"from","currency":"EUR","amountMinor":189000}}',
    );
    // In the studio's own list the service has no price: which price is its own is the studio's to say.
    const { services } = await run(studio.kernel.run(commands.service.list, {}, studio.owner));
    expect(services.map(({ name, price }) => [name, price?.amountMinor ?? null])).toEqual([
      ['Familienshooting', 29000],
      ['Business-Porträt', null],
    ]);
    await studio.close();
  });

  it('throws away copy that claims more than the site says, and builds from the site’s own words', async () => {
    const studio = await fresh();
    const copy = {
      heroHeading: 'Das preisgekrönte Studio',
      heroText: 'Über 20 Jahre Erfahrung.',
      servicesHeading: 'Leistungen',
      services: [],
      aboutHeading: null,
      aboutText: null,
      closingHeading: 'Kontakt',
      closingText: null,
      searchDescription: 'Lichtwerk.',
    };
    const { composed } = await ready(studio, { copy });
    expect(composed.copyWritten).toBe(false);
    const { run: seen } = await statusOf(studio);
    expect(seen?.feed.at(-2)?.line).toEqual({
      code: 'copy',
      facts: { written: false, reason: 'invented' },
    });
    const stored = await sql<{ blocks: unknown }>(
      `select v.blocks from page_versions v join pages p on p.id = v.page_id where p.studio_id = $1`,
      [studio.studioId],
    );
    expect(JSON.stringify(stored)).not.toMatch(/preisgekrönt|20 Jahre/);
    await studio.close();
  });

  it('places a photograph only if it is this studio’s, ready and described', async () => {
    const studio = await fresh();
    const described = await readyPhoto(studio, 'Eine Familie im Park');
    const undescribed = await readyPhoto(studio, null);
    const foreign = await readyPhoto(other, 'Ein fremdes Bild');
    const { composed } = await ready(studio, {
      pictureIds: [described.id, undescribed.id, foreign.id],
    });
    const stored = await sql<{ blocks: unknown }>(
      `select v.blocks from page_versions v join pages p on p.id = v.page_id where p.studio_id = $1`,
      [studio.studioId],
    );
    const refs = [...JSON.stringify(stored).matchAll(/"ref":"([0-9a-f]{32})"/g)].map(
      ([, ref]) => ref,
    );
    expect(refs).toEqual([described.ref]);
    expect(composed.pages).toHaveLength(3);
    expect((await statusOf(studio)).run?.summary?.pictures).toBe(1);
    await studio.close();
  });

  it('never changes what the public sees: a live page gets a new version next to it', async () => {
    const studio = await fresh();
    // The studio has a live homepage of its own.
    const mine = await run(
      studio.kernel.run(
        commands.page.create,
        {
          locale: 'de',
          path: '/',
          navOrder: null,
          document: {
            title: 'Meine Startseite',
            seoTitle: null,
            seoDescription: null,
            blocks: [{ type: 'hero', id: 'start', heading: 'Von Hand geschrieben', actions: [] }],
          },
        },
        studio.owner,
      ),
    );
    const asked = await studio.kernel.run(
      commands.page.publish,
      { pageId: mine.id, version: 1 },
      studio.owner,
    );
    if (asked.status !== 'proposed') throw new Error('Publishing must be a proposal.');
    await studio.kernel.approve(asked.proposal.id, studio.owner);

    await ready(studio);
    const live = await run(
      studio.kernel.run(commands.site.viewPage, { path: '/' }, studio.visitor),
    );
    expect(live.page?.title).toBe('Meine Startseite');
    const listed = await run(studio.kernel.run(commands.page.list, {}, studio.owner));
    const home = listed.pages.find((page) => page.path === '/');
    expect(home).toMatchObject({ publishedVersion: 1, latestVersion: 2 });
    await studio.close();
  });

  it('goes live as a whole when a person approves it, and never by a job', async () => {
    const studio = await fresh();
    await ready(studio);
    expect(await codeOf(studio.kernel.run(commands.site.publish, {}, jobs(studio)))).toBe(
      'forbidden',
    );
    expect(await codeOf(studio.kernel.run(commands.site.publish, {}, studio.staff))).toBe(
      'forbidden',
    );

    const asked = await studio.kernel.run(commands.site.publish, {}, studio.owner);
    if (asked.status !== 'proposed') throw new Error('Publishing the site must be a proposal.');
    expect(asked.proposal.preview.facts).toEqual([
      { key: 'host', value: studio.host },
      { key: 'pages', value: '3' },
      { key: 'addresses', value: '/, /kontakt, /preise' },
    ]);
    // Asking changed nothing.
    const before = await run(
      studio.kernel.run(commands.site.viewPage, { path: '/preise' }, studio.visitor),
    );
    expect(before.page).toBeNull();

    await studio.kernel.approve(asked.proposal.id, studio.owner);
    const prices = await run(
      studio.kernel.run(commands.site.viewPage, { path: '/preise' }, studio.visitor),
    );
    expect(prices.page?.title).toBe('Preise');
    expect(prices.site.menu.map((entry) => entry.path)).toEqual(['/preise', '/kontakt']);
    // Nothing is waiting any more.
    expect(await codeOf(studio.kernel.run(commands.site.publish, {}, studio.owner))).toBe(
      'conflict:nothing_to_publish',
    );
    await studio.close();
  });
});
