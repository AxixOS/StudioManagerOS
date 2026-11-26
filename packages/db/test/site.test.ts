/**
 * The public site's tables (ADR 0013):
 *   - a host name finds its studio through one narrow question
 *   - a version is never changed, and a page's address is fixed
 *   - the public reads see live versions only
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queries, type Database } from '../src/index.ts';
import { demoPeople, demoStudios } from '../src/local/index.ts';
import {
  asAppUser,
  asSuperuser,
  failureOf,
  INSUFFICIENT_PRIVILEGE,
  openDatabase,
} from './helpers.ts';

const A = demoStudios.a;
const B = demoStudios.b;
const FOREIGN_KEY_VIOLATION = '23503';
const CHECK_VIOLATION = '23514';

let db: Database;

beforeAll(async () => {
  db = openDatabase();
  // Two more hosts for studio A: its own domain, proven, and one nobody has proven yet.
  await asSuperuser(async (client) => {
    await client.query(
      `insert into domains (studio_id, host, kind, verified_at) values
         ($1, 'www.atelier-nord.example', 'custom', now()),
         ($1, 'unproven.atelier-nord.example', 'custom', null)`,
      [A.id],
    );
  });
});

afterAll(async () => {
  await db.close();
});

const version = (studioId: string, pageId: string, number: number, title: string) => ({
  studioId,
  pageId,
  version: number,
  schemaVersion: 1,
  title,
  seoTitle: null,
  seoDescription: null,
  blocks: [{ id: 'intro', type: 'rich-text' }],
  createdByType: 'user',
  createdById: demoPeople.ownerA.id,
});

describe('finding the studio of a host', () => {
  it("answers with the studio and the studio's main host", async () => {
    expect(await db.siteForHost(A.host)).toEqual({ studioId: A.id, primaryHost: A.host });
    expect(await db.siteForHost(B.host)).toEqual({ studioId: B.id, primaryHost: B.host });
  });

  it('ignores upper case and surrounding spaces', async () => {
    expect(await db.siteForHost(` ${A.host.toUpperCase()} `)).toEqual({
      studioId: A.id,
      primaryHost: A.host,
    });
  });

  it("names the main host for a studio's second domain, so the site can redirect there", async () => {
    expect(await db.siteForHost('www.atelier-nord.example')).toEqual({
      studioId: A.id,
      primaryHost: A.host,
    });
  });

  it('does not answer for a domain nobody has proven', async () => {
    expect(await db.siteForHost('unproven.atelier-nord.example')).toBeUndefined();
  });

  it.each(['nobody.localhost', '', '%', '%.localhost', 'a'.repeat(300)])(
    'does not answer for %j',
    async (host) => {
      expect(await db.siteForHost(host)).toBeUndefined();
    },
  );

  it('is the only way to see a host without a studio: the table itself stays closed', async () => {
    await asAppUser(async (client) => {
      const direct = await client.query('select host from domains');
      expect(direct.rowCount).toBe(0);
      const asked = await client.query(`select * from site_for_host($1)`, [B.host]);
      expect(asked.rows).toEqual([{ studio_id: B.id, primary_host: B.host }]);
    });
  });
});

describe('pages and versions', () => {
  it('the public reads return live versions only', async () => {
    const result = await db.withStudio(A.id, async (tx) => {
      const page = await queries.site.insertPage(tx, {
        studioId: A.id,
        groupId: '0193a000-0000-7000-8000-0000000000f1',
        locale: 'de',
        path: '/test-live',
        navOrder: 3,
      });
      const first = await queries.site.insertPageVersion(tx, version(A.id, page.id, 1, 'First'));
      const draftOnly = await queries.site.findPublishedPage(tx, '/test-live');

      const at = new Date('2026-11-14T09:00:00Z');
      await queries.site.setPublishedVersion(tx, page.id, first.id, at);
      // A newer version exists, but nobody published it.
      await queries.site.insertPageVersion(tx, version(A.id, page.id, 2, 'Second'));

      const live = await queries.site.findPublishedPage(tx, '/test-live');
      const lines = await queries.site.listPublishedPages(tx);
      const summaries = await queries.site.listPages(tx);

      await queries.site.setPublishedVersion(tx, page.id, null, at);
      const offline = await queries.site.findPublishedPage(tx, '/test-live');
      return { page, draftOnly, live, lines, summaries, offline };
    });

    expect(result.draftOnly).toBeUndefined();
    expect(result.live?.version).toMatchObject({ version: 1, title: 'First' });
    expect(result.lines.find((line) => line.id === result.page.id)).toMatchObject({
      path: '/test-live',
      locale: 'de',
      navOrder: 3,
      title: 'First',
      publishedAt: new Date('2026-11-14T09:00:00Z'),
    });
    expect(result.summaries.find((line) => line.page.id === result.page.id)).toMatchObject({
      latest: { version: 2, title: 'Second' },
      publishedVersion: 1,
    });
    expect(result.offline).toBeUndefined();
  });

  it("a page cannot go live with another page's version", async () => {
    const failure = await failureOf(() =>
      db.withStudio(A.id, async (tx) => {
        const one = await queries.site.insertPage(tx, {
          studioId: A.id,
          groupId: '0193a000-0000-7000-8000-0000000000f2',
          locale: 'de',
          path: '/test-one',
          navOrder: null,
        });
        const other = await queries.site.insertPage(tx, {
          studioId: A.id,
          groupId: '0193a000-0000-7000-8000-0000000000f3',
          locale: 'de',
          path: '/test-other',
          navOrder: null,
        });
        const foreign = await queries.site.insertPageVersion(
          tx,
          version(A.id, other.id, 1, 'Other'),
        );
        await queries.site.setPublishedVersion(tx, one.id, foreign.id, new Date());
      }),
    );
    expect(failure).toBe(FOREIGN_KEY_VIOLATION);
  });

  it.each(['/Upper', '/trailing/', 'no-slash', '/double//slash', '/with space', '/umlaut-ü', ''])(
    'an address must have one spelling: %j is refused',
    async (path) => {
      const failure = await failureOf(() =>
        db.withStudio(A.id, (tx) =>
          queries.site.insertPage(tx, {
            studioId: A.id,
            groupId: '0193a000-0000-7000-8000-0000000000f4',
            locale: 'de',
            path,
            navOrder: null,
          }),
        ),
      );
      expect(failure).toBe(CHECK_VIOLATION);
    },
  );

  const FROZEN: [what: string, statement: string][] = [
    ["a version's blocks", `update page_versions set blocks = '[]'`],
    ["a version's title", `update page_versions set title = 'rewritten'`],
    ['a version', 'delete from page_versions'],
    ["a page's kind", `update pages set kind = 'post'`],
    ["a page's language", `update pages set locale = 'en'`],
    ['where a redirect starts', `update redirects set from_path = '/elsewhere'`],
    ['a page', 'delete from pages'],
    ['the look of a site, by deleting it', 'delete from site_settings'],
  ];

  it.each(FROZEN)('the application cannot change or remove %s', async (_what, statement) => {
    const failure = await failureOf(() =>
      db.withStudio(A.id, (tx) => tx.execute(sql.raw(statement))),
    );
    expect(failure).toBe(INSUFFICIENT_PRIVILEGE);
  });

  describe('an address that was ever public', () => {
    const page = (path: string) => ({
      studioId: A.id,
      groupId: crypto.randomUUID(),
      locale: 'de',
      path,
      navOrder: null,
    });
    const redirect = (fromPath: string, toPath: string) => ({
      studioId: A.id,
      fromPath,
      toPath,
      reason: 'moved' as const,
      createdByType: 'user',
      createdById: demoPeople.ownerA.id,
    });

    it('cannot change unless a redirect from it is there already', async () => {
      const moving = await db.withStudio(A.id, async (tx) => {
        const made = await queries.site.insertPage(tx, page('/war-oeffentlich'));
        const first = await queries.site.insertPageVersion(tx, version(A.id, made.id, 1, 'Was'));
        await queries.site.setPublishedVersion(tx, made.id, first.id, new Date());
        // Taken offline again: it has still been public, and somebody may hold its address.
        await queries.site.setPublishedVersion(tx, made.id, null, new Date());
        return made;
      });

      const bare = await failureOf(() =>
        db.withStudio(A.id, (tx) =>
          queries.site.movePage(tx, moving.id, '/neue-adresse', new Date()),
        ),
      );
      expect(bare).toBe(CHECK_VIOLATION);

      const moved = await db.withStudio(A.id, async (tx) => {
        await queries.redirects.insertRedirect(tx, redirect('/war-oeffentlich', '/neue-adresse'));
        return queries.site.movePage(tx, moving.id, '/neue-adresse', new Date());
      });
      expect(moved?.path).toBe('/neue-adresse');
      expect(await db.redirectFor(A.host, '/war-oeffentlich')).toBe('/neue-adresse');
    });

    it('is free to change while the page never was public', async () => {
      const moved = await db.withStudio(A.id, async (tx) => {
        const made = await queries.site.insertPage(tx, page('/nie-oeffentlich'));
        await queries.site.insertPageVersion(tx, version(A.id, made.id, 1, 'Never'));
        return queries.site.movePage(tx, made.id, '/nie-oeffentlich-anders', new Date());
      });
      expect(moved?.path).toBe('/nie-oeffentlich-anders');
      expect(await db.redirectFor(A.host, '/nie-oeffentlich')).toBeUndefined();
    });

    it('keeps the moment it first was public, through publishing again and going offline', async () => {
      const first = new Date('2026-11-14T09:00:00Z');
      const later = new Date('2026-11-16T15:30:00Z');
      const kept = await db.withStudio(A.id, async (tx) => {
        const made = await queries.site.insertPage(tx, page('/erstes-mal'));
        const one = await queries.site.insertPageVersion(tx, version(A.id, made.id, 1, 'One'));
        const two = await queries.site.insertPageVersion(tx, version(A.id, made.id, 2, 'Two'));
        expect(made.firstPublishedAt).toBeNull();
        await queries.site.setPublishedVersion(tx, made.id, one.id, first);
        await queries.site.setPublishedVersion(tx, made.id, null, later);
        return queries.site.setPublishedVersion(tx, made.id, two.id, later);
      });
      expect(kept).toMatchObject({ publishedAt: later, firstPublishedAt: first });

      const rewritten = await failureOf(() =>
        db.withStudio(A.id, (tx) =>
          tx.execute(sql`update pages set first_published_at = now() where id = ${kept?.id}`),
        ),
      );
      expect(rewritten).toBe(CHECK_VIOLATION);
    });
  });

  describe('where an address leads', () => {
    const lead = (fromPath: string, toPath: string) => ({
      studioId: A.id,
      fromPath,
      toPath,
      reason: 'added' as const,
      createdByType: 'user',
      createdById: demoPeople.ownerA.id,
    });

    it('is answered for one exact host and one exact address, and for nothing else', async () => {
      await db.withStudio(A.id, (tx) =>
        queries.redirects.insertRedirect(tx, lead('/alte-galerie.html', '/')),
      );
      expect(await db.redirectFor(A.host, '/alte-galerie.html')).toBe('/');
      // Its second, proven domain is the same site. Another studio's host is not.
      expect(await db.redirectFor('www.atelier-nord.example', '/alte-galerie.html')).toBe('/');
      expect(await db.redirectFor(B.host, '/alte-galerie.html')).toBeUndefined();
      expect(await db.redirectFor('unproven.atelier-nord.example', '/alte-galerie.html')).toBe(
        undefined,
      );
      expect(await db.redirectFor(A.host, '/alte-galerie')).toBeUndefined();
      expect(await db.redirectFor(A.host, `/${'x'.repeat(400)}`)).toBeUndefined();
    });

    it('is left out while a page is public at that very address: the page wins', async () => {
      const made = await db.withStudio(A.id, async (tx) => {
        await queries.redirects.insertRedirect(tx, lead('/bald-eine-seite', '/'));
        const page = await queries.site.insertPage(tx, {
          studioId: A.id,
          groupId: crypto.randomUUID(),
          locale: 'de',
          path: '/bald-eine-seite',
          navOrder: null,
        });
        const first = await queries.site.insertPageVersion(tx, version(A.id, page.id, 1, 'Soon'));
        return { page, first };
      });
      expect(await db.redirectFor(A.host, '/bald-eine-seite')).toBe('/');

      await db.withStudio(A.id, (tx) =>
        queries.site.setPublishedVersion(tx, made.page.id, made.first.id, new Date()),
      );
      expect(await db.redirectFor(A.host, '/bald-eine-seite')).toBeUndefined();

      await db.withStudio(A.id, (tx) =>
        queries.site.setPublishedVersion(tx, made.page.id, null, new Date()),
      );
      expect(await db.redirectFor(A.host, '/bald-eine-seite')).toBe('/');
    });

    it('cannot be listed without a studio: the table itself stays closed', async () => {
      await asAppUser(async (client) => {
        expect((await client.query('select 1 from redirects')).rowCount).toBe(0);
      });
    });

    it.each([
      ['an address that leads to itself', '/kreis', '/kreis'],
      ['an address with a question in it', '/alt?seite=2', '/'],
      ['an address in upper case', '/Alt', '/'],
      ['an address that ends in a slash', '/alt/', '/'],
      ['a destination that is no page address', '/alt', '/Neu Seite'],
    ])('refuses %s', async (_what, fromPath, toPath) => {
      const failure = await failureOf(() =>
        db.withStudio(A.id, (tx) => queries.redirects.insertRedirect(tx, lead(fromPath, toPath))),
      );
      expect(failure).toBe(CHECK_VIOLATION);
    });

    it('follows a page that moves again, so nobody is sent on twice', async () => {
      await db.withStudio(A.id, async (tx) => {
        await queries.redirects.insertRedirect(tx, lead('/ganz-alt', '/alt-ziel'));
        await queries.redirects.insertRedirect(tx, lead('/auch-alt', '/alt-ziel'));
        expect(await queries.redirects.retargetRedirects(tx, '/alt-ziel', '/neues-ziel')).toBe(2);
        const led = await queries.redirects.listRedirectsTo(tx, '/neues-ziel');
        expect(led.map((entry) => entry.fromPath).sort()).toEqual(['/auch-alt', '/ganz-alt']);
      });
    });
  });

  it('a studio has one look, and choosing again replaces it', async () => {
    const settings = await db.withStudio(B.id, async (tx) => {
      await queries.site.saveSiteLook(tx, {
        studioId: B.id,
        layout: 'editorial',
        palette: 'first',
        now: new Date(),
      });
      await queries.site.saveSiteLook(tx, {
        studioId: B.id,
        layout: 'classic',
        palette: 'second',
        now: new Date(),
      });
      const all = await tx.execute(sql`select 1 from site_settings`);
      return { found: await queries.site.findSiteSettings(tx), rows: all.rowCount };
    });
    expect(settings.rows).toBe(1);
    expect(settings.found).toMatchObject({ layout: 'classic', palette: 'second' });
  });

  it('the main host of a studio is readable from inside it', async () => {
    expect(await db.withStudio(A.id, (tx) => queries.site.findPrimaryHost(tx))).toBe(A.host);
  });
});
