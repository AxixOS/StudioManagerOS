/**
 * Redirects, moving a page and the kinds of page, end to end against Postgres
 * (ADR 0038). The rules under test:
 *   - an address that was ever public never just disappears
 *   - a redirect never starts where a page is public, and never leads where none is
 *   - nothing about where an address leads changes without a person's approval
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { auditOf, codeOf, ownerA } from './helpers.ts';
import { run } from './media-helpers.ts';
import {
  createPage,
  createSiteHarness,
  document,
  isLive,
  publish,
  view,
  type SiteHarness,
} from './site-helpers.ts';

let site: SiteHarness;
let home: string;
let prices: string;

beforeAll(async () => {
  site = await createSiteHarness('site-redirects');
  home = await createPage(site, { path: '/', title: 'Start', navOrder: 0 });
  prices = await createPage(site, { path: '/preise', title: 'Preise', navOrder: 1 });
  await publish(site, home);
  await publish(site, prices);
});

afterAll(async () => {
  await site.close();
});

/** Asks for something that needs approval, and approves it as the owner. */
async function approved(asked: Promise<{ status: string; proposal?: { id: string } }>) {
  const result = await asked;
  if (result.status !== 'proposed' || result.proposal === undefined) {
    throw new Error('Expected a proposal.');
  }
  return site.kernel.approve(result.proposal.id, site.owner);
}

const leads = async (): Promise<Record<string, string>> => {
  const { redirects } = await run(site.kernel.run(commands.redirect.list, {}, site.staff));
  return Object.fromEntries(redirects.map((redirect) => [redirect.from, redirect.to]));
};
const leadsFor = (host: string, path: string) => site.db.redirectFor(host, path);

describe('an old address', () => {
  const add = (from: string, to: string, actor = site.owner) =>
    site.kernel.run(commands.redirect.add, { from, to }, actor);

  it('leads to a page only after a person approved exactly that', async () => {
    const proposed = await add('/preisliste.html', '/preise');
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(proposed.proposal.preview.facts).toEqual([
      { key: 'from', value: `${site.host}/preisliste.html` },
      { key: 'to', value: `${site.host}/preise` },
      { key: 'replaces', value: '' },
    ]);
    expect(await leadsFor(site.host, '/preisliste.html')).toBeUndefined();

    await site.kernel.approve(proposed.proposal.id, site.owner);
    expect(await leadsFor(site.host, '/preisliste.html')).toBe('/preise');
    const { redirects } = await run(site.kernel.run(commands.redirect.list, {}, site.staff));
    expect(redirects).toEqual([
      {
        id: expect.any(String) as string,
        from: '/preisliste.html',
        to: '/preise',
        reason: 'added',
        createdAt: expect.any(String) as string,
        leadsToPage: true,
      },
    ]);
  });

  it('cannot start where a page is public, lead where none is, or lead to itself', async () => {
    const draft = await createPage(site, { path: '/entwurf', title: 'Entwurf' });
    expect(await codeOf(add('/preise', '/'))).toBe('conflict:address_is_live');
    expect(await codeOf(add('/alt', '/entwurf'))).toBe('conflict:target_not_live');
    expect(await codeOf(add('/alt', '/gibt-es-nicht'))).toBe('conflict:target_not_live');
    expect(await codeOf(add('/preisliste.html', '/preise'))).toBe('conflict:redirect_exists');
    // Not in the one spelling an address is kept in: refused before anything is looked up.
    expect(await codeOf(add('/Alt/', '/preise'))).toBe('invalid_input');
    expect(await codeOf(add('/alt', '/alt'))).toBe('conflict:same_address');
    expect(draft).not.toBe('');
  });

  it('can be pointed somewhere else, and the person is told where it led before', async () => {
    const proposed = await add('/preisliste.html', '/');
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(proposed.proposal.preview.facts).toContainEqual({ key: 'replaces', value: '/preise' });
    await site.kernel.approve(proposed.proposal.id, site.owner);
    expect(await leads()).toEqual({ '/preisliste.html': '/' });
  });

  it('is the owner’s to decide: a team member can look, a visitor cannot even do that', async () => {
    expect(await codeOf(add('/team-alt', '/preise', site.staff))).toBe('forbidden');
    expect(await codeOf(site.kernel.run(commands.redirect.list, {}, site.visitor))).toBe(
      'forbidden',
    );
    expect(await codeOf(site.kernel.run(commands.redirect.list, {}, ownerA))).toBe('resolved');
    expect((await run(site.kernel.run(commands.redirect.list, {}, ownerA))).redirects).toEqual([]);
  });

  it('is taken away through an approved step too, and answers "not found" again', async () => {
    const { redirects } = await run(site.kernel.run(commands.redirect.list, {}, site.owner));
    const [only] = redirects;
    if (only === undefined) throw new Error('expected one redirect');
    const proposed = await site.kernel.run(
      commands.redirect.remove,
      { redirectId: only.id },
      site.owner,
    );
    expect(await leadsFor(site.host, '/preisliste.html')).toBe('/');
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    await site.kernel.approve(proposed.proposal.id, site.owner);
    expect(await leadsFor(site.host, '/preisliste.html')).toBeUndefined();
    expect(
      await codeOf(site.kernel.run(commands.redirect.remove, { redirectId: only.id }, site.owner)),
    ).toBe('not_found:redirect');
  });
});

describe('a list of old addresses', () => {
  const bring = (lines: { from: string; to: string }[]) =>
    site.kernel.run(commands.redirect.import, { lines }, site.owner);

  it('is one proposal that counts out what it would do', async () => {
    const proposed = await bring([
      { from: '/galerie.html', to: '/' },
      { from: '/kosten.php', to: '/preise' },
      // A page is public there: the page answers, and the line is left alone.
      { from: '/preise', to: '/' },
    ]);
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(proposed.proposal.preview.facts).toEqual([
      { key: 'host', value: site.host },
      { key: 'written', value: '2' },
      { key: 'changed', value: '0' },
      { key: 'served', value: '1' },
      { key: 'unchanged', value: '0' },
      { key: 'first', value: '/galerie.html → /' },
    ]);
    expect(await leads()).toEqual({});

    const result = await site.kernel.approve(proposed.proposal.id, site.owner);
    expect(result.output).toEqual({ written: 2, served: 1 });
    expect(await leads()).toEqual({ '/galerie.html': '/', '/kosten.php': '/preise' });
    expect(await isLive(site, '/preise')).toBe(true);
  });

  it('is refused as a whole if one line leads where no page is public, and names the line', async () => {
    const refused = bring([
      { from: '/gut.html', to: '/preise' },
      { from: '/schlecht.html', to: '/nirgends' },
    ]);
    await expect(refused).rejects.toMatchObject({
      code: 'invalid_input',
      reason: 'redirects_refused',
      issues: [{ path: 'lines.1', code: 'target_not_live' }],
    });
    expect(await leads()).not.toHaveProperty('/gut.html');
  });

  it('counts what changes and what stays, and writes only what changes', async () => {
    const proposed = await bring([
      { from: '/galerie.html', to: '/' },
      { from: '/kosten.php', to: '/' },
      { from: '/neu.html', to: '/preise' },
    ]);
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(proposed.proposal.preview.facts).toEqual(
      expect.arrayContaining([
        { key: 'written', value: '2' },
        { key: 'changed', value: '1' },
        { key: 'unchanged', value: '1' },
      ]),
    );
    await site.kernel.approve(proposed.proposal.id, site.owner);
    expect(await leads()).toEqual({
      '/galerie.html': '/',
      '/kosten.php': '/',
      '/neu.html': '/preise',
    });
  });

  it('refuses an address that is named twice, and a list with nothing left to do', async () => {
    expect(
      await codeOf(
        bring([
          { from: '/doppelt', to: '/' },
          { from: '/doppelt', to: '/preise' },
        ]),
      ),
    ).toBe('invalid_input');
    expect(await codeOf(bring([{ from: '/galerie.html', to: '/' }]))).toBe(
      'conflict:nothing_to_redirect',
    );
  });

  it('keeps the addresses out of the audit log: it says how many there were', async () => {
    const entries = (await auditOf('redirect.import')).filter(
      (entry) => entry.studio_id === site.studioId && entry.outcome === 'proposed',
    );
    expect(entries[0]?.detail).toEqual({ input: { lines: 3 } });
  });
});

describe('moving a page', () => {
  const move = (pageId: string, path: string) =>
    site.kernel.run(commands.page.move, { pageId, path }, site.owner);

  it('that was public leaves its old address leading to the new one', async () => {
    const proposed = await move(prices, '/preise-2027');
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(proposed.proposal.preview.facts).toEqual([
      { key: 'page', value: 'Preise' },
      { key: 'from', value: `${site.host}/preise` },
      { key: 'to', value: `${site.host}/preise-2027` },
      { key: 'redirect', value: 'yes' },
      // The one address that led to /preise from the list above.
      { key: 'followers', value: '1' },
    ]);
    expect(await isLive(site, '/preise')).toBe(true);

    await site.kernel.approve(proposed.proposal.id, site.owner);
    expect(await isLive(site, '/preise')).toBe(false);
    expect((await view(site, '/preise-2027')).page.title).toBe('Preise');
    expect(await leadsFor(site.host, '/preise')).toBe('/preise-2027');
    // What led to the old address leads to the new one directly: nobody is sent on twice.
    expect((await leads())['/neu.html']).toBe('/preise-2027');
    expect((await view(site, '/')).site.menu).toContainEqual({
      title: 'Preise',
      path: '/preise-2027',
    });
  });

  it('back to where it was leaves no circle', async () => {
    await approved(move(prices, '/preise'));
    expect((await view(site, '/preise')).page.title).toBe('Preise');
    const now = await leads();
    expect(now['/preise-2027']).toBe('/preise');
    expect(now).not.toHaveProperty('/preise');
    expect(now['/neu.html']).toBe('/preise');
    expect(await leadsFor(site.host, '/preise')).toBeUndefined();
  });

  it('that never was public leaves nothing behind: nobody can hold its address', async () => {
    const draft = await createPage(site, { path: '/noch-geheim', title: 'Geheim' });
    const proposed = await move(draft, '/immer-noch-geheim');
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(proposed.proposal.preview.facts).toContainEqual({ key: 'redirect', value: 'no' });
    await site.kernel.approve(proposed.proposal.id, site.owner);
    expect(await leads()).not.toHaveProperty('/noch-geheim');
  });

  it('is refused onto another page’s address, onto its own, or by a team member', async () => {
    expect(await codeOf(move(prices, '/'))).toBe('conflict:path_taken');
    expect(await codeOf(move(prices, '/preise'))).toBe('conflict:same_address');
    expect(await codeOf(move(prices, '/Preise'))).toBe('invalid_input');
    expect(
      await codeOf(
        site.kernel.run(commands.page.move, { pageId: prices, path: '/kosten' }, site.staff),
      ),
    ).toBe('forbidden');
  });
});

describe('a page goes public where a redirect was', () => {
  it('takes the address: the person is told where it led, and the redirect is gone', async () => {
    const pageId = await createPage(site, { path: '/galerie', title: 'Galerie' });
    // A draft does not answer yet, so an old address may still lead away from here.
    await approved(
      site.kernel.run(
        commands.redirect.import,
        { lines: [{ from: '/galerie', to: '/' }] },
        site.owner,
      ),
    );
    expect(await leadsFor(site.host, '/galerie')).toBe('/');

    const proposed = await site.kernel.run(
      commands.page.publish,
      { pageId, version: 1 },
      site.owner,
    );
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(proposed.proposal.preview.facts).toContainEqual({ key: 'endsRedirect', value: '/' });
    await site.kernel.approve(proposed.proposal.id, site.owner);

    expect((await view(site, '/galerie')).page.title).toBe('Galerie');
    expect(await leadsFor(site.host, '/galerie')).toBeUndefined();
    expect(await leads()).not.toHaveProperty('/galerie');
  });

  it('taking a page offline says how many addresses lead to it', async () => {
    const proposed = await site.kernel.run(commands.page.unpublish, { pageId: prices }, site.owner);
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    // /preise-2027 and /neu.html lead to /preise.
    expect(proposed.proposal.preview.facts).toContainEqual({ key: 'redirects', value: '2' });
    const listed = await run(site.kernel.run(commands.redirect.list, {}, site.owner));
    expect(listed.redirects.every((redirect) => redirect.leadsToPage)).toBe(true);
  });
});

describe('the kinds of page', () => {
  const create = (kind: 'page' | 'landing' | 'post', path: string, navOrder: number | null) =>
    site.kernel.run(
      commands.page.create,
      { locale: 'de', kind, path, navOrder, document: document(`Seite ${path}`) },
      site.staff,
    );

  it('a landing page stands in no menu and shows none', async () => {
    expect(await codeOf(create('landing', '/aktion', 3))).toBe('conflict:not_for_the_menu');
    const landing = await run(create('landing', '/aktion', null));
    expect(landing).toMatchObject({ kind: 'landing', navOrder: null });
    await publish(site, landing.id);

    const seen = await view(site, '/aktion');
    expect(seen.page.kind).toBe('landing');
    expect(seen.site.menu).toEqual([]);
    // Every other page keeps its menu, and the landing page is not in it.
    const elsewhere = (await view(site, '/')).site.menu;
    expect(elsewhere.length).toBeGreaterThan(0);
    expect(elsewhere.map((entry) => entry.path)).not.toContain('/aktion');
  });

  it('a blog post is a page of the same blocks, and says so', async () => {
    const post = await run(create('post', '/blog/erster-eintrag', null));
    expect(post.kind).toBe('post');
    await publish(site, post.id);
    expect((await view(site, '/blog/erster-eintrag')).page.kind).toBe('post');
  });

  it('a page is a page unless it says otherwise', async () => {
    const plain = await run(
      site.kernel.run(
        commands.page.create,
        { locale: 'de', path: '/kontakt', navOrder: 5, document: document('Kontakt') },
        site.staff,
      ),
    );
    expect(plain.kind).toBe('page');
  });
});
