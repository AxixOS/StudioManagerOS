/**
 * An onboarding run from end to end (ADR 0036), against Postgres, the local
 * object store, the fixture websites and the stand-in model:
 *
 *   - the address of a studio's site becomes a draft built from blocks, with
 *     that studio's services and only the prices its site states
 *   - a site that cannot be read ends the run with the exact reason
 *   - a model that says more than the site does changes nothing but a count
 */
import { STAND_IN_DESCRIPTION, standInModel, type Model } from '@studio/ai';
import { commands } from '@studio/core';
import type { Extraction, WrittenCopy } from '@studio/core/onboarding';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  collectStep,
  composeStep,
  picturesReady,
  readStep,
  runOnboarding,
  understandStep,
} from '../src/functions/onboarding/run.ts';
import {
  asJobs,
  done,
  newStudio,
  openBench,
  pricesOnPages,
  startRun,
  statusOf,
  type Bench,
  type Studio,
} from './onboarding-helpers.ts';

let bench: Bench;

beforeAll(async () => {
  bench = await openBench(inject('postgres').appUrl);
});

afterAll(async () => {
  await bench.close();
});

/** Everything written into the studio's pages, as one text to search. */
async function draftText(studio: Studio): Promise<string> {
  const { pages } = await done(bench.kernel.run(commands.page.list, {}, studio.owner));
  const documents = await Promise.all(
    pages.map((page) =>
      done(bench.kernel.run(commands.page.get, { pageId: page.id }, studio.owner)),
    ),
  );
  return JSON.stringify(documents.map((version) => version.document));
}

/**
 * The same without the names of photographs: each is 32 random characters and
 * may hold any digits, so a test that looks for a number looks at the words only.
 */
const draftWords = async (studio: Studio): Promise<string> =>
  (await draftText(studio)).replace(/"ref":"[0-9a-f]{32}"/g, '');

/** A model that answers like the stand-in, and then changes its answer. */
const tampering = (change: (purpose: string, answer: unknown) => unknown): Model => ({
  converse: (request) => standInModel().converse(request),
  async complete(request) {
    const honest = await standInModel().complete(request);
    return { ...honest, output: change(request.purpose, honest.output) };
  },
});

describe('the address of a studio’s website', () => {
  let studio: Studio;

  beforeAll(async () => {
    studio = await newStudio(bench);
    const run = await startRun(bench, studio, bench.fixtures.url('lichtwerk'));
    expect(await runOnboarding(bench.deps(), run)).toBe('ready');
  });

  it('produces a progress feed in which every number was counted', async () => {
    const run = await statusOf(bench, studio);
    expect(run.status).toBe('ready');
    expect(run.feed.map((entry) => entry.line)).toEqual([
      { code: 'reading', facts: { host: new URL(bench.fixtures.url('lichtwerk')).host } },
      // Five pages; one more is closed to robots and was left alone. On one page a script
      // would fill in a part, and on one the clients' reviews were left out.
      { code: 'read', facts: { pages: 5, skipped: 1, scripted: 1, reviews: 1 } },
      {
        code: 'services',
        facts: {
          names: ['Familienshooting', 'Neugeborenen-Shooting', 'Business-Porträt'],
          more: 0,
          priced: 3,
        },
      },
      // Eight photographs on the pages. All eight were taken; the site described four of them.
      // One has no description, and three carry the studio's name, which describes none.
      { code: 'pictures', facts: { found: 8, kept: 8, described: 4 } },
      { code: 'rating', facts: { value: '4.8', count: 120 } },
      // The four without one get a drafted description each, as a suggestion (plan decision 8c).
      { code: 'descriptions', facts: { asked: 4, drafted: 4, overBudget: false } },
      { code: 'copy', facts: { written: true, reason: null } },
      { code: 'draft', facts: { pages: 3, services: 3 } },
    ]);
    expect(run.summary).toMatchObject({
      pagesRead: 5,
      services: 3,
      prices: 3,
      pictures: 4,
      leftOut: 0,
      copyWritten: true,
      rating: { value: '4.8', count: 120 },
      draftPages: [
        { path: '/', title: 'Startseite' },
        { path: '/preise', title: 'Preise' },
        { path: '/kontakt', title: 'Kontakt' },
      ],
    });
  });

  it('keeps each drafted description as a suggestion, and none as a photograph’s description', async () => {
    const { assets } = await done(bench.kernel.run(commands.asset.list, {}, studio.owner));
    const withSuggestion = assets.filter((asset) => asset.suggestion !== null);
    expect(withSuggestion).toHaveLength(4);
    for (const asset of withSuggestion) {
      // Drafted for a photograph without a description, and not made its description.
      expect(asset.alt).toBeNull();
      expect(asset.suggestion).toBe(STAND_IN_DESCRIPTION.de);
    }
    // The four the site described keep the site's own words, and get no suggestion.
    expect(assets.filter((asset) => asset.alt !== null && asset.suggestion === null)).toHaveLength(
      4,
    );
  });

  it('becomes a draft with the studio’s services and exactly its three stated prices', async () => {
    expect(await pricesOnPages(bench, studio)).toEqual([29000, 34000, 189000]);
    const text = await draftText(studio);
    for (const service of ['Familienshooting', 'Neugeborenen-Shooting', 'Business-Porträt']) {
      expect(text).toContain(service);
    }
    // Each price under the name its own line gives it: the third is a price for teams, and says so.
    expect(text).toContain('"name":"Business-Porträt für Teams"');
    expect(text).not.toContain('"name":"Business-Porträt"');
    // On the site, and not a price: a client's remark, a year, a count of families, a count of pictures.
    expect(await draftWords(studio)).not.toMatch(/500|2014|1\.400|"20 /);
    // Nor is the credit towards an order of prints: it names an amount, and is no price.
    expect(text).not.toMatch(/Gutschrift|"amountMinor":3000\b/);
    expect(text).toContain('hallo@lichtwerk.example');
    // The rating Google gave for this very website, in the site's way of writing numbers.
    expect(text).toContain('"value":"4,8"');
  });

  it('is not public: a visitor finds no page until somebody publishes', async () => {
    for (const path of ['/', '/preise', '/kontakt']) {
      const seen = await done(bench.kernel.run(commands.site.viewPage, { path }, studio.visitor));
      expect(seen.page, path).toBeNull();
    }
  });

  it('brings the photographs into the library, and puts on a page only those the site described', async () => {
    const { assets } = await done(bench.kernel.run(commands.asset.list, {}, studio.owner));
    expect(assets).toHaveLength(8);
    expect(assets.every((asset) => asset.status === 'ready')).toBe(true);
    // One the site says nothing about, and three it describes with its own name.
    const undescribed = assets.filter((asset) => asset.alt === null);
    expect(undescribed.map((asset) => asset.fileName).sort()).toEqual([
      'park.jpg',
      'wand-1.jpg',
      'wand-2.jpg',
      'wand-3.jpg',
    ]);

    const text = await draftText(studio);
    const refs = new Set([...text.matchAll(/"ref":"([0-9a-f]{32})"/g)].map(([, ref]) => ref));
    expect(refs.size).toBe(4);
    for (const asset of undescribed) expect(refs.has(asset.ref), asset.fileName).toBe(false);
    expect(text).not.toContain('Lichtwerk Fotostudio Beispielstadt');
    expect(text).toContain('Eine Familie lacht auf einer Sommerwiese');
  });

  it('seeds the studio’s services and lead sources, and starts in the old site’s colour', async () => {
    const { services } = await done(bench.kernel.run(commands.service.list, {}, studio.owner));
    // The site states 1.890 for "Business-Porträt für Teams". That is on the price page, and
    // it is not the price of a business portrait: the studio's own list leaves that open.
    expect(services.map(({ name, price }) => [name, price?.kind, price?.amountMinor])).toEqual([
      ['Familienshooting', 'fixed', 29000],
      ['Neugeborenen-Shooting', 'from', 34000],
      ['Business-Porträt', undefined, undefined],
    ]);
    const { sources } = await done(bench.kernel.run(commands.leadSource.list, {}, studio.owner));
    expect(sources).toHaveLength(4);
    const site = await done(bench.kernel.run(commands.site.get, {}, studio.owner));
    expect(site.look.palette).toBe('atelier');
  });

  it('was paid for by the platform, call by call', async () => {
    const budget = await done(bench.kernel.run(commands.ai.budget, {}, asJobs(studio.studioId)));
    // The stand-in costs nothing. That the two calls were counted is what matters.
    expect(budget).toMatchObject({ spentMicroUsd: 0, left: true });
    const calls = await bench.db.withStudio(studio.studioId, async (tx) => {
      const { queries } = await import('@studio/db');
      return [
        ...(await queries.ai.callsOf(tx, 'onboarding.extract-services')),
        ...(await queries.ai.callsOf(tx, 'onboarding.compose-copy')),
      ];
    });
    expect(
      calls.map(({ purpose, payer, model, outcome }) => [purpose, payer, model, outcome]),
    ).toEqual([
      ['onboarding.extract-services', 'platform', 'stand-in', 'ok'],
      ['onboarding.compose-copy', 'platform', 'stand-in', 'ok'],
    ]);
  });

  it('goes live on the studio’s host when a person approves publishing it', async () => {
    const asked = await bench.kernel.run(commands.site.publish, {}, studio.owner);
    if (asked.status !== 'proposed') throw new Error('Publishing the site must be a proposal.');
    await bench.kernel.approve(asked.proposal.id, studio.owner);
    const prices = await done(
      bench.kernel.run(commands.site.viewPage, { path: '/preise' }, studio.visitor),
    );
    expect(prices.page?.title).toBe('Preise');
    expect(JSON.stringify(prices.page?.blocks).match(/"amountMinor":\d+/g)).toEqual([
      '"amountMinor":29000',
      '"amountMinor":34000',
      '"amountMinor":189000',
    ]);
  });
});

describe('a site that cannot be read', () => {
  it.each([
    ['blocked', 'turned_away', ['reading', 'refused']],
    ['private', 'robots', ['reading', 'refused']],
    ['scripted', 'script_built', ['reading', 'refused']],
    ['download', 'not_a_website', ['reading', 'refused']],
    // It was read. There was just nothing on it to build from.
    ['empty', 'too_little', ['reading', 'read', 'refused']],
  ] as const)('%s: the run ends as %s, and says so', async (site, reason, feed) => {
    const studio = await newStudio(bench);
    const run = await startRun(bench, studio, bench.fixtures.url(site));
    expect(await runOnboarding(bench.deps(), run)).toBe('ended');

    const ended = await statusOf(bench, studio);
    expect(ended).toMatchObject({ status: 'refused', refusal: reason, summary: null });
    expect(ended.feed.map((entry) => entry.line.code)).toEqual(feed);
    expect(ended.feed.at(-1)?.line).toEqual({ code: 'refused', facts: { reason } });
    // Nothing was built, and no model was asked.
    expect((await done(bench.kernel.run(commands.page.list, {}, studio.owner))).pages).toEqual([]);
    expect(
      (await done(bench.kernel.run(commands.service.list, {}, studio.owner))).services,
    ).toEqual([]);
  });

  it('this machine and the private network are not websites to read', async () => {
    for (const url of ['http://127.0.0.1:1/', 'http://169.254.169.254/latest/meta-data/']) {
      const studio = await newStudio(bench);
      const run = await startRun(bench, studio, url);
      await runOnboarding(bench.deps(), run);
      expect(await statusOf(bench, studio)).toMatchObject({
        status: 'refused',
        refusal: 'not_public',
      });
    }
  });
});

describe('a model that says more than the site does', () => {
  it('cannot put a price or a service into the draft: it only changes a count', async () => {
    const studio = await newStudio(bench);
    const run = await startRun(bench, studio, bench.fixtures.url('lichtwerk'));
    const lying = tampering((purpose, answer) => {
      if (purpose !== 'onboarding.extract-services') return answer;
      const extraction = answer as Extraction;
      return {
        ...extraction,
        services: [
          ...extraction.services.map((service) => ({
            ...service,
            prices: [
              ...service.prices,
              // Half price, on a line the site does not have.
              {
                label: service.name,
                amountMinor: 9900,
                currency: 'EUR',
                quote: `${service.name}: 99 €`,
              },
            ],
          })),
          { name: 'Hochzeitsreportage', summary: [], prices: [] },
        ],
      };
    });
    expect(await runOnboarding(bench.deps(lying), run)).toBe('ready');

    expect(await pricesOnPages(bench, studio)).toEqual([29000, 34000, 189000]);
    expect(await draftWords(studio)).not.toMatch(/Hochzeitsreportage|9900/);
    const ended = await statusOf(bench, studio);
    expect(ended.feed.find((entry) => entry.line.code === 'left_out')?.line).toEqual({
      code: 'left_out',
      facts: { services: 1, prices: 3, details: 0 },
    });
    expect(ended.summary?.leftOut).toBe(4);
    const { services } = await done(bench.kernel.run(commands.service.list, {}, studio.owner));
    expect(services.map((service) => service.name)).not.toContain('Hochzeitsreportage');
  });

  it('gets its copy thrown away whole when the copy claims an award or a number', async () => {
    const studio = await newStudio(bench);
    const run = await startRun(bench, studio, bench.fixtures.url('lichtwerk'));
    const boasting = tampering((purpose, answer) =>
      purpose === 'onboarding.compose-copy'
        ? {
            ...(answer as WrittenCopy),
            heroText: 'Das preisgekrönte Studio mit 25 Jahren Erfahrung.',
          }
        : answer,
    );
    expect(await runOnboarding(bench.deps(boasting), run)).toBe('ready');
    expect(await draftText(studio)).not.toMatch(/preisgekrönt|25 Jahren/);
    const ended = await statusOf(bench, studio);
    expect(ended.feed.find((entry) => entry.line.code === 'copy')?.line).toEqual({
      code: 'copy',
      facts: { written: false, reason: 'invented' },
    });
    // The draft is there all the same, in the site's own words.
    expect(ended.summary).toMatchObject({ copyWritten: false, services: 3, prices: 3 });
  });

  it('ends the run as ours to fix when it declines to read the site', async () => {
    const studio = await newStudio(bench);
    const run = await startRun(bench, studio, bench.fixtures.url('lichtwerk'));
    const declining: Model = {
      converse: (request) => standInModel().converse(request),
      complete: async (request) => ({
        ...(await standInModel().complete(request)),
        stop: 'refusal',
        output: null,
      }),
    };
    expect(await runOnboarding(bench.deps(declining), run)).toBe('ended');
    const ended = await statusOf(bench, studio);
    expect(ended.status).toBe('failed');
    expect(ended.feed.at(-1)?.line).toEqual({ code: 'failed', facts: {} });
    expect((await done(bench.kernel.run(commands.page.list, {}, studio.owner))).pages).toEqual([]);
  });
});

describe('the platform’s budget', () => {
  const spend = (studio: Studio, costMicroUsd: number) =>
    done(
      bench.kernel.run(
        commands.ai.recordUsage,
        {
          purpose: 'onboarding.extract-services',
          payer: 'platform',
          model: 'claude-opus-5-5',
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costMicroUsd,
          latencyMs: 1,
          outcome: 'ok',
        },
        asJobs(studio.studioId),
      ),
    );

  it('running out before the site is understood ends the run, and says that this is why', async () => {
    const studio = await newStudio(bench);
    const run = await startRun(bench, studio, bench.fixtures.url('lichtwerk'));
    const deps = bench.deps();
    expect(await readStep(deps, run)).not.toBe(false);
    await spend(studio, 5_000_000);
    expect(await understandStep(deps, run)).toBe(false);
    expect(await statusOf(bench, studio)).toMatchObject({
      status: 'refused',
      refusal: 'over_budget',
    });
  });

  it('running out before the copy is written still gives a draft, in the site’s own words', async () => {
    const studio = await newStudio(bench);
    const run = await startRun(bench, studio, bench.fixtures.url('lichtwerk'));
    const deps = bench.deps();
    const read = await readStep(deps, run);
    const facts = await understandStep(deps, run);
    if (read === false || facts === false) throw new Error('The run ended early.');
    await spend(studio, 5_000_000);

    const collected = await collectStep(deps, run, {
      pictures: read.pictures,
      facts,
      website: bench.fixtures.url('lichtwerk'),
    });
    await picturesReady(deps, run, collected.assetIds);
    expect(await composeStep(deps, run, { facts, colours: read.colours, ...collected })).toEqual({
      pages: 3,
      copyWritten: false,
    });
    const ended = await statusOf(bench, studio);
    expect(ended.status).toBe('ready');
    expect(ended.feed.find((entry) => entry.line.code === 'copy')?.line).toEqual({
      code: 'copy',
      facts: { written: false, reason: 'over_budget' },
    });
    expect(await pricesOnPages(bench, studio)).toEqual([29000, 34000, 189000]);
  });
});
