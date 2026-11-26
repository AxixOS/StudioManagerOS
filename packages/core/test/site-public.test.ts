/**
 * What a visitor is told about a site as a whole: its languages, its menu, the
 * way home, what is in season, and how it looks.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { sampleBlocks } from '../src/testing/index.ts';
import { auditOf, codeOf } from './helpers.ts';
import {
  createPage,
  createSiteHarness,
  publish,
  view,
  visit,
  type SiteHarness,
} from './site-helpers.ts';

let site: SiteHarness;
const ids: Record<string, string> = {};

beforeAll(async () => {
  site = await createSiteHarness('site-public');
  // A German site with an English side. The English homepage lives at /en.
  ids.home = await createPage(site, { path: '/', title: 'Startseite' });
  ids.homeEn = await createPage(site, {
    path: '/en',
    title: 'Home',
    locale: 'en',
    translationOf: ids.home,
  });
  ids.sessions = await createPage(site, {
    path: '/fotoshootings',
    title: 'Fotoshootings',
    navOrder: 1,
  });
  ids.business = await createPage(site, { path: '/fotoshootings/business', title: 'Business' });
  ids.prices = await createPage(site, { path: '/preise', title: 'Preise', navOrder: 2 });
  ids.pricesEn = await createPage(site, {
    path: '/en/prices',
    title: 'Prices',
    locale: 'en',
    navOrder: 2,
    translationOf: ids.prices,
  });
  ids.contact = await createPage(site, { path: '/kontakt', title: 'Kontakt', navOrder: 3 });
  for (const name of ['home', 'homeEn', 'sessions', 'business', 'prices', 'contact']) {
    await publish(site, ids[name] ?? '');
  }
});

afterAll(async () => {
  await site.close();
});

describe('languages', () => {
  it('a page names its other language only once that one is live', async () => {
    expect((await view(site, '/preise')).page.alternates).toEqual([]);
    await publish(site, ids.pricesEn ?? '');
    expect((await view(site, '/preise')).page.alternates).toEqual([
      { locale: 'en', path: '/en/prices' },
    ]);
    expect((await view(site, '/en/prices')).page.alternates).toEqual([
      { locale: 'de', path: '/preise' },
    ]);
  });

  it('a page that was never translated stands alone', async () => {
    expect((await view(site, '/kontakt')).page.alternates).toEqual([]);
  });

  it('every page knows the homepage of each language', async () => {
    expect((await view(site, '/kontakt')).site.homes).toEqual([
      { locale: 'de', path: '/' },
      { locale: 'en', path: '/en' },
    ]);
  });

  it('a page has one translation per language', async () => {
    const second = site.kernel.run(
      commands.page.create,
      {
        locale: 'en',
        path: '/en/pricing',
        navOrder: null,
        translationOf: ids.prices,
        document: { title: 'Pricing', seoTitle: null, seoDescription: null, blocks: [] },
      },
      site.owner,
    );
    expect(await codeOf(second)).toBe('conflict:translation_exists');
  });
});

describe('finding the way', () => {
  it('each language has its own menu, in the studio’s order', async () => {
    expect((await view(site, '/')).site.menu).toEqual([
      { title: 'Fotoshootings', path: '/fotoshootings' },
      { title: 'Preise', path: '/preise' },
      { title: 'Kontakt', path: '/kontakt' },
    ]);
    expect((await view(site, '/en')).site.menu).toEqual([{ title: 'Prices', path: '/en/prices' }]);
  });

  it('a page leads back to the homepage of its own language', async () => {
    expect((await view(site, '/fotoshootings/business')).page.trail).toEqual([
      { title: 'Startseite', path: '/' },
      { title: 'Fotoshootings', path: '/fotoshootings' },
    ]);
    expect((await view(site, '/en/prices')).page.trail).toEqual([{ title: 'Home', path: '/en' }]);
    expect((await view(site, '/')).page.trail).toEqual([]);
  });

  it('the sitemap lists live pages only, each with its other languages', async () => {
    const draft = await createPage(site, { path: '/entwurf', title: 'Entwurf', navOrder: 9 });
    const result = await site.kernel.run(commands.site.viewMap, {}, site.visitor);
    if (result.status !== 'done') throw new Error('site.view-map did not run.');

    expect(result.output.host).toBe(site.host);
    expect(result.output.pages.map((page) => page.path)).toEqual([
      '/',
      '/en',
      '/en/prices',
      '/fotoshootings',
      '/fotoshootings/business',
      '/kontakt',
      '/preise',
    ]);
    expect(result.output.pages.find((page) => page.path === '/en')?.alternates).toEqual([
      { locale: 'de', path: '/' },
    ]);
    // The draft is in no menu either, although it has a place in one.
    expect((await view(site, '/')).site.menu.map((link) => link.path)).not.toContain('/entwurf');
    expect(draft).toBeTypeOf('string');
  });

  it('an address that is not a page’s address has no page, whatever it contains', async () => {
    for (const path of [
      '/Preise',
      '/preise/',
      '/../etc/passwd',
      '/%00',
      '',
      '/' + 'a'.repeat(500),
    ]) {
      expect((await visit(site, path)).page, path).toBeNull();
    }
  });

  it('an address with no page is still answered in the site’s look, menu and language', async () => {
    const german = await visit(site, '/gibt-es-nicht');
    expect(german.page).toBeNull();
    expect(german.site).toMatchObject({
      host: site.host,
      locale: 'de',
      look: { layout: 'classic', palette: 'atelier' },
      year: new Date().getFullYear(),
    });
    expect(german.site.menu.map((link) => link.path)).toContain('/preise');
    // Under the English homepage the answer is English, with the English menu.
    const english = await visit(site, '/en/no-such-page');
    expect(english.site.locale).toBe('en');
    expect(english.site.menu).toEqual([{ title: 'Prices', path: '/en/prices' }]);
  });
});

describe('a seasonal call to action', () => {
  it('is on the page from its first day to its last, in the studio’s own time zone', async () => {
    const pageId = await createPage(site, {
      path: '/gutscheine',
      title: 'Gutscheine',
      document: {
        blocks: [
          sampleBlocks.faq,
          { ...sampleBlocks.cta, id: 'advent', showFrom: '2026-11-27', showUntil: '2026-12-24' },
        ],
      },
    });
    await publish(site, pageId);
    const blocksAt = async (instant: string): Promise<string[]> =>
      (await view(site, '/gutscheine', site.kernelAt(new Date(instant)))).page.blocks.map(
        (block) => block.id,
      );

    expect(await blocksAt('2026-11-26T12:00:00Z')).toEqual(['faq']);
    expect(await blocksAt('2026-11-27T12:00:00Z')).toEqual(['faq', 'advent']);
    // 23:30 in London on the 24th is already the 25th in Vienna, where this studio is.
    expect(await blocksAt('2026-12-24T22:59:00Z')).toEqual(['faq', 'advent']);
    expect(await blocksAt('2026-12-24T23:30:00Z')).toEqual(['faq']);
  });
});

describe('the look of a site', () => {
  it('is the default until the studio chooses', async () => {
    const read = await site.kernel.run(commands.site.get, {}, site.owner);
    expect(read).toEqual({
      status: 'done',
      output: { host: site.host, look: { layout: 'classic', palette: 'atelier' } },
    });
  });

  it('changes only after a person approves the new one', async () => {
    const proposed = await site.kernel.run(
      commands.site.setLook,
      { layout: 'editorial', palette: 'onyx' },
      site.owner,
    );
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(proposed.proposal.preview.facts).toEqual([
      { key: 'site', value: site.host },
      { key: 'layout', value: 'editorial' },
      { key: 'palette', value: 'onyx' },
      { key: 'currentLayout', value: 'classic' },
      { key: 'currentPalette', value: 'atelier' },
    ]);
    expect((await view(site, '/')).site.look).toEqual({ layout: 'classic', palette: 'atelier' });

    await site.kernel.approve(proposed.proposal.id, site.owner);
    expect((await view(site, '/')).site.look).toEqual({ layout: 'editorial', palette: 'onyx' });
    expect((await auditOf('site.set-look')).at(-1)).toMatchObject({
      outcome: 'ok',
      entity_type: 'site',
    });
  });

  it('must be one of the looks that exist', async () => {
    const run = (input: unknown) =>
      codeOf(site.kernel.runByName('site.set-look', input, site.owner));
    expect(await run({ layout: 'classic', palette: 'neon' })).toBe('invalid_input');
    expect(await run({ layout: 'classic', palette: 'onyx', brand: '#FF0000' })).toBe(
      'invalid_input',
    );
  });
});
