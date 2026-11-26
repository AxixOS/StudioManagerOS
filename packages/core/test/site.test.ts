/**
 * Pages from draft to live and back, end to end against Postgres. The rule
 * under test throughout: the public sees a version only after a person
 * approved exactly that version.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { asVisitor, sampleBlocks, samplePage } from '../src/testing/index.ts';
import { A, auditOf, codeOf, ownerA, sql } from './helpers.ts';
import {
  createPage,
  createSiteHarness,
  document,
  isLive,
  publish,
  view,
  visit,
  type SiteHarness,
} from './site-helpers.ts';

let site: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('site-drafts');
});

afterAll(async () => {
  await site.close();
});

const lines = async () => {
  const result = await site.kernel.run(commands.page.list, {}, site.owner);
  if (result.status !== 'done') throw new Error('page.list did not run.');
  return result.output.pages;
};

describe('a new page', () => {
  it('is a draft: listed in the admin, absent from the public site', async () => {
    const pageId = await createPage(site, { path: '/', title: 'Startseite', navOrder: 0 });

    expect(await lines()).toEqual([
      {
        id: pageId,
        groupId: expect.any(String) as string,
        locale: 'de',
        kind: 'page',
        path: '/',
        title: 'Startseite',
        navOrder: 0,
        latestVersion: 1,
        publishedVersion: null,
        publishedAt: null,
        draft: false,
        scheduled: null,
      },
    ]);
    expect(await isLive(site, '/')).toBe(false);
    const map = await site.kernel.run(commands.site.viewMap, {}, site.visitor);
    expect(map).toEqual({ status: 'done', output: { host: site.host, pages: [] } });
  });

  it('cannot take an address that is in use', async () => {
    expect(
      await codeOf(
        site.kernel.run(
          commands.page.create,
          { locale: 'de', path: '/', navOrder: null, document: document('Zweite Startseite') },
          site.owner,
        ),
      ),
    ).toBe('conflict:path_taken');
  });

  it.each(['/Preise', '/preise/', '/api/x', 'preise'])(
    'cannot have the address %j',
    async (path) => {
      expect(
        await codeOf(
          site.kernel.run(
            commands.page.create,
            { locale: 'de', path, navOrder: null, document: document('x') },
            site.owner,
          ),
        ),
      ).toBe('invalid_input');
    },
  );

  it('keeps every block exactly as it was written', async () => {
    const pageId = await createPage(site, {
      path: '/alles',
      title: samplePage.title,
      document: samplePage,
    });
    const read = await site.kernel.run(commands.page.get, { pageId }, site.owner);
    expect(read).toEqual({
      status: 'done',
      output: {
        pageId,
        locale: 'de',
        path: '/alles',
        version: 1,
        live: false,
        document: samplePage,
      },
    });
  });
});

describe('publishing', () => {
  let pageId: string;

  beforeAll(async () => {
    pageId = await createPage(site, { path: '/preise', title: 'Preise', navOrder: 2 });
  });

  it('is a proposal: asking for it changes nothing', async () => {
    const proposed = await site.kernel.run(
      commands.page.publish,
      { pageId, version: 1 },
      site.owner,
    );
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(proposed.proposal.preview.facts).toEqual([
      { key: 'page', value: 'Preise' },
      { key: 'address', value: `${site.host}/preise` },
      { key: 'version', value: '1' },
      { key: 'replaces', value: '' },
      { key: 'endsRedirect', value: '' },
    ]);
    expect(await isLive(site, '/preise')).toBe(false);

    await site.kernel.approve(proposed.proposal.id, site.owner);
    const live = await view(site, '/preise');
    expect(live.page).toMatchObject({ locale: 'de', path: '/preise', title: 'Preise' });
    expect(live.page.blocks).toEqual(document('Preise').blocks);
    expect(live.site).toMatchObject({
      name: 'Studio site-drafts (test)',
      host: site.host,
      look: { layout: 'classic', palette: 'atelier' },
      menu: [{ title: 'Preise', path: '/preise' }],
    });
  });

  it('leaves two audit entries that name the page: the proposal and its approval', async () => {
    const entries = (await auditOf('page.publish')).filter(
      (entry) => entry.studio_id === site.studioId,
    );
    expect(entries.map((entry) => entry.outcome)).toEqual(['proposed', 'ok']);
    expect(entries[1]).toMatchObject({ entity_type: 'page', actor_type: 'user', door: 'ui' });
  });

  it('a saved draft does not reach the public until it is published itself', async () => {
    const saved = await site.kernel.run(
      commands.page.saveDraft,
      { pageId, baseVersion: 1, document: document('Preise 2027') },
      site.owner,
    );
    expect(saved).toEqual({ status: 'done', output: { pageId, version: 2 } });

    expect((await view(site, '/preise')).page.title).toBe('Preise');
    expect((await lines()).find((line) => line.id === pageId)).toMatchObject({
      title: 'Preise 2027',
      latestVersion: 2,
      publishedVersion: 1,
    });

    await publish(site, pageId, 2);
    expect((await view(site, '/preise')).page.title).toBe('Preise 2027');
  });

  it('publishing the older version again is the undo', async () => {
    await publish(site, pageId, 1);
    expect((await view(site, '/preise')).page.title).toBe('Preise');
    const versions = await sql('select version from page_versions where page_id = $1 order by 1', [
      pageId,
    ]);
    expect(versions).toEqual([{ version: 1 }, { version: 2 }]);
  });

  it('a save based on an older version is refused, and nothing is written', async () => {
    const stale = site.kernel.run(
      commands.page.saveDraft,
      { pageId, baseVersion: 1, document: document('Überschrieben') },
      site.owner,
    );
    expect(await codeOf(stale)).toBe('conflict:stale_version');
    expect((await lines()).find((line) => line.id === pageId)?.latestVersion).toBe(2);
  });

  it('the audit entry of a save names the page and the version, not the content', async () => {
    const entry = (await auditOf('page.save-draft')).find(
      (row) => row.studio_id === site.studioId && row.outcome === 'ok',
    );
    expect(entry?.detail).toEqual({ input: { pageId, baseVersion: 1 } });
  });

  it('refuses what cannot work before anyone is asked to approve it', async () => {
    const run = (input: { pageId: string; version: number }) =>
      codeOf(site.kernel.run(commands.page.publish, input, site.owner));
    expect(await run({ pageId, version: 1 })).toBe('conflict:already_live');
    expect(await run({ pageId, version: 9 })).toBe('not_found:version');
    expect(await run({ pageId: site.studioId, version: 1 })).toBe('not_found:page');

    const empty = await createPage(site, {
      path: '/leer',
      title: 'Leer',
      document: { blocks: [] },
    });
    expect(await run({ pageId: empty, version: 1 })).toBe('conflict:empty_page');
  });

  it('taking a page offline is a proposal too, and keeps its versions', async () => {
    const offline = await site.kernel.run(commands.page.unpublish, { pageId }, site.owner);
    if (offline.status !== 'proposed') throw new Error('expected a proposal');
    expect((await view(site, '/preise')).page.title).toBe('Preise');

    await site.kernel.approve(offline.proposal.id, site.owner);
    expect(await isLive(site, '/preise')).toBe(false);
    expect((await lines()).find((line) => line.id === pageId)).toMatchObject({
      latestVersion: 2,
      publishedVersion: null,
      publishedAt: null,
    });
    expect(await codeOf(site.kernel.run(commands.page.unpublish, { pageId }, site.owner))).toBe(
      'conflict:not_live',
    );
  });
});

describe('who may do what', () => {
  let pageId: string;

  beforeAll(async () => {
    pageId = await createPage(site, { path: '/team', title: 'Team' });
  });

  it('a team member prepares a page and cannot put it in front of the public', async () => {
    const saved = await site.kernel.run(
      commands.page.saveDraft,
      { pageId, baseVersion: 1, document: document('Unser Team') },
      site.staff,
    );
    expect(saved.status).toBe('done');
    expect(
      await codeOf(site.kernel.run(commands.page.publish, { pageId, version: 2 }, site.staff)),
    ).toBe('forbidden');
    expect(
      await codeOf(
        site.kernel.run(
          commands.site.setLook,
          { layout: 'editorial', palette: 'onyx' },
          site.staff,
        ),
      ),
    ).toBe('forbidden');
  });

  it('an assistant role reads and changes nothing', async () => {
    expect((await site.kernel.run(commands.page.list, {}, site.assistant)).status).toBe('done');
    expect(
      await codeOf(
        site.kernel.run(
          commands.page.saveDraft,
          { pageId, baseVersion: 2, document: document('x') },
          site.assistant,
        ),
      ),
    ).toBe('forbidden');
  });

  it('a visitor can run the two public reads and nothing else', async () => {
    const attempts = [
      site.kernel.run(commands.page.list, {}, site.visitor),
      site.kernel.run(commands.page.get, { pageId }, site.visitor),
      site.kernel.run(commands.site.get, {}, site.visitor),
      site.kernel.run(commands.page.publish, { pageId, version: 2 }, site.visitor),
      site.kernel.run(commands.site.setLook, { layout: 'classic', palette: 'onyx' }, site.visitor),
      site.kernel.run(commands.studio.get, {}, site.visitor),
      site.kernel.run(commands.member.list, {}, site.visitor),
    ];
    for (const attempt of attempts) expect(await codeOf(attempt)).toBe('forbidden');
  });

  it('a visitor cannot approve a proposal', async () => {
    const proposed = await site.kernel.run(
      commands.page.publish,
      { pageId, version: 2 },
      site.owner,
    );
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    expect(await codeOf(site.kernel.approve(proposed.proposal.id, site.visitor))).toBe(
      'forbidden:approval_needs_a_person',
    );
    expect(await isLive(site, '/team')).toBe(false);
  });

  it('a page is found on its own studio’s site only', async () => {
    await publish(site, pageId, 2);
    expect((await view(site, '/team')).page.title).toBe('Unser Team');
    const elsewhere = await site.kernel.run(
      commands.site.viewPage,
      { path: '/team' },
      asVisitor(A),
    );
    expect(elsewhere).toMatchObject({ status: 'done', output: { page: null } });
    // Not even a member of another studio can name the page by its id.
    expect(await codeOf(site.kernel.run(commands.page.get, { pageId }, ownerA))).toBe(
      'not_found:page',
    );
  });

  it('looking at the public site leaves no trace in the audit log, found or not', async () => {
    await view(site, '/team');
    await visit(site, '/gibt-es-nicht');
    await codeOf(site.kernel.run(commands.page.list, {}, site.visitor));
    const traces = await sql(
      `select action from audit_log where studio_id = $1 and actor_type = 'visitor'`,
      [site.studioId],
    );
    expect(traces).toEqual([]);
  });

  it('what a visitor receives names no id, no version number and nobody', async () => {
    const page = await view(site, '/team');
    const map = await site.kernel.run(commands.site.viewMap, {}, site.visitor);
    for (const payload of [page, map]) {
      expect(JSON.stringify(payload)).not.toMatch(
        /groupId|pageId|studioId|createdBy|"version"|navOrder|[0-9a-f]{8}-[0-9a-f]{4}-7/,
      );
    }
    expect(page.page.blocks[0]).toMatchObject({ id: sampleBlocks.faq.id });
  });
});
