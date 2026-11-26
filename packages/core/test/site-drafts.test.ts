/**
 * A page's working copy, end to end against Postgres (ADR 0037). The rules
 * under test:
 *   - what was typed is saved as it is, finished or not, and nobody outside sees it
 *   - a save that did not see the newest working copy changes nothing
 *   - a version is cut only from a finished page, and takes the working copy with it
 */
import { demoPeople } from '@studio/db/local';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { toDraft, type DraftDocument } from '../src/site/domain/index.ts';
import { asUser, sampleBlocks } from '../src/testing/index.ts';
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
let pageId: string;

beforeAll(async () => {
  site = await createSiteHarness('site-working-copy');
  pageId = await createPage(site, { path: '/preise', title: 'Preise', navOrder: 1 });
});

afterAll(async () => {
  await site.close();
});

const open = (actor = site.owner) => run(site.kernel.run(commands.page.draft, { pageId }, actor));

const autosave = (baseRevision: number, typed: DraftDocument, actor = site.owner) =>
  site.kernel.run(commands.page.autosave, { pageId, baseRevision, document: typed }, actor);

const line = async () => {
  const { pages } = await run(site.kernel.run(commands.page.list, {}, site.owner));
  return pages.find((page) => page.id === pageId);
};

/** A page somebody is in the middle of: a new block that has no heading and no question yet. */
const unfinished: DraftDocument = {
  ...toDraft(document('Preise 2027')),
  blocks: [{ type: 'faq', id: 'faq', heading: '', items: [] }],
};

describe('a page nobody is editing', () => {
  it('opens as its newest version, with no working copy', async () => {
    expect(await open()).toEqual({
      pageId,
      locale: 'de',
      path: '/preise',
      version: 1,
      publishedVersion: null,
      revision: 0,
      document: toDraft(document('Preise')),
      savedAt: null,
      savedByOther: false,
    });
    expect(await line()).toMatchObject({ latestVersion: 1, draft: false });
  });
});

describe('the editor’s save', () => {
  it('keeps what was typed as it is, finished or not', async () => {
    const saved = await run(autosave(0, unfinished));
    expect(saved).toMatchObject({ pageId, revision: 1 });

    const opened = await open();
    expect(opened).toMatchObject({ revision: 1, version: 1, savedByOther: false });
    expect(opened.document).toEqual(unfinished);
    expect(opened.savedAt).toBe(saved.savedAt);
  });

  it('cuts no version and shows nothing to the public', async () => {
    await publish(site, pageId, 1);
    expect(await line()).toMatchObject({ latestVersion: 1, publishedVersion: 1, draft: true });
    expect((await view(site, '/preise')).page.title).toBe('Preise');
    const newest = await run(site.kernel.run(commands.page.get, { pageId }, site.owner));
    expect(newest.document.title).toBe('Preise');
  });

  it('is refused when it did not see the newest working copy, and then changes nothing', async () => {
    const typed = { ...unfinished, title: 'Preise ab Januar' };
    // Somebody began a working copy while this editor still showed the version.
    expect(await codeOf(autosave(0, typed))).toBe('conflict:stale_draft');
    expect((await run(autosave(1, typed))).revision).toBe(2);
    // A second window that still holds revision 1.
    expect(await codeOf(autosave(1, { ...unfinished, title: 'Überschrieben' }))).toBe(
      'conflict:stale_draft',
    );
    expect(await open()).toMatchObject({ revision: 2, document: { title: 'Preise ab Januar' } });
  });

  it('tells a colleague that somebody else saved last', async () => {
    const colleague = asUser({
      userId: demoPeople.staffA.id,
      email: demoPeople.staffA.email,
      studioId: site.studioId,
      role: 'staff',
    });
    expect(await open(colleague)).toMatchObject({ revision: 2, savedByOther: true });
  });

  it('leaves no audit entry of its own; only the refused saves are recorded', async () => {
    const entries = (await auditOf('page.autosave')).filter(
      (entry) => entry.studio_id === site.studioId,
    );
    expect(entries.map((entry) => entry.outcome)).toEqual(['failed', 'failed']);
    expect(entries[0]?.detail).toEqual({ code: 'conflict', reason: 'stale_draft' });
  });

  it('is refused when it holds more than any page could', async () => {
    const huge = { ...unfinished, title: 'x'.repeat(201) };
    expect(await codeOf(autosave(2, huge))).toBe('invalid_input');
  });
});

describe('how the page would look', () => {
  it('is the newest version while something is missing, and what is missing is named', async () => {
    const preview = await run(site.kernel.run(commands.page.previewDraft, { pageId }, site.staff));
    expect(preview.issues).toEqual([
      { path: ['blocks', 0, 'heading'], code: 'missing' },
      { path: ['blocks', 0, 'items'], code: 'too_few' },
    ]);
    // Nothing unfinished is drawn: not the title that was typed, not the empty block.
    expect(preview.view.page).toMatchObject({ path: '/preise', title: 'Preise' });
    expect(JSON.stringify(preview.view)).not.toContain('Preise ab Januar');
  });

  it('is the working copy inside the site’s frame once it is finished', async () => {
    const finished = toDraft(document('Preise 2027', { blocks: [sampleBlocks['price-list']] }));
    await run(autosave(2, finished));
    const preview = await run(site.kernel.run(commands.page.previewDraft, { pageId }, site.staff));
    expect(preview.issues).toEqual([]);
    expect(preview.view.page).toMatchObject({ path: '/preise', title: 'Preise 2027' });
    expect(preview.view.page?.blocks[0]?.type).toBe('price-list');
    // The menu shows the title as it is being typed. The public's menu does not.
    expect(preview.view.site.menu).toEqual([{ title: 'Preise 2027', path: '/preise' }]);
    expect((await view(site, '/preise')).site.menu).toEqual([{ title: 'Preise', path: '/preise' }]);
  });
});

describe('cutting a version', () => {
  const cut = (input: { baseVersion: number; draftRevision?: number }, title = 'Preise 2027') =>
    site.kernel.run(
      commands.page.saveDraft,
      { pageId, ...input, document: document(title, { blocks: [sampleBlocks['price-list']] }) },
      site.owner,
    );

  it('is refused past a working copy: somebody’s typing waits there', async () => {
    expect(await codeOf(cut({ baseVersion: 1 }))).toBe('conflict:draft_open');
    expect(await codeOf(cut({ baseVersion: 1, draftRevision: 2 }))).toBe('conflict:stale_draft');
    expect(await line()).toMatchObject({ latestVersion: 1, draft: true });
  });

  it('from the working copy makes the next version, and the working copy is gone', async () => {
    expect(await run(cut({ baseVersion: 1, draftRevision: 3 }))).toEqual({ pageId, version: 2 });
    expect(await line()).toMatchObject({ latestVersion: 2, publishedVersion: 1, draft: false });
    expect(await open()).toMatchObject({ revision: 0, version: 2, savedAt: null });
    // Still not public: publishing version 2 is its own, approved step.
    expect((await view(site, '/preise')).page.title).toBe('Preise');
  });

  it('is refused when it names a working copy that is no longer there', async () => {
    expect(await codeOf(cut({ baseVersion: 2, draftRevision: 3 }))).toBe('conflict:stale_draft');
    expect(await line()).toMatchObject({ latestVersion: 2 });
  });

  it('shows in the page’s history, newest first, with who cut it and what is live', async () => {
    const history = await run(site.kernel.run(commands.page.versions, { pageId }, site.owner));
    expect(history.versions).toEqual([
      {
        version: 2,
        title: 'Preise 2027',
        createdAt: expect.any(String) as string,
        by: 'you',
        live: false,
      },
      {
        version: 1,
        title: 'Preise',
        createdAt: expect.any(String) as string,
        by: 'you',
        live: true,
      },
    ]);
    const colleague = asUser({
      userId: demoPeople.staffA.id,
      email: demoPeople.staffA.email,
      studioId: site.studioId,
      role: 'staff',
    });
    const seen = await run(site.kernel.run(commands.page.versions, { pageId }, colleague));
    expect(seen.versions.map((version) => version.by)).toEqual(['colleague', 'colleague']);
  });
});

describe('throwing a working copy away', () => {
  it('takes only the working copy the person was looking at', async () => {
    await run(autosave(0, { ...unfinished, title: 'Verworfen' }));
    await run(autosave(1, { ...unfinished, title: 'Verworfen, zweiter Satz' }));
    const discard = (revision: number) =>
      site.kernel.run(commands.page.discardDraft, { pageId, revision }, site.staff);

    expect(await codeOf(discard(1))).toBe('conflict:stale_draft');
    expect(await open()).toMatchObject({ revision: 2 });

    expect(await run(discard(2))).toEqual({ pageId });
    expect(await open()).toMatchObject({ revision: 0, document: { title: 'Preise 2027' } });
    expect(await line()).toMatchObject({ latestVersion: 2, draft: false });
  });
});

describe('who may', () => {
  it('a team member writes, an assistant only reads the history, a visitor nothing', async () => {
    const typed = toDraft(document('Vom Team'));
    expect((await run(autosave(0, typed, site.staff))).revision).toBe(1);
    expect(await codeOf(autosave(1, typed, site.assistant))).toBe('forbidden');
    expect(await codeOf(open(site.assistant))).toBe('forbidden');
    const history = site.kernel.run(commands.page.versions, { pageId }, site.assistant);
    expect((await history).status).toBe('done');

    const { visitor } = site;
    for (const attempt of [
      site.kernel.run(commands.page.draft, { pageId }, visitor),
      site.kernel.run(commands.page.previewDraft, { pageId }, visitor),
      site.kernel.run(commands.page.versions, { pageId }, visitor),
    ]) {
      expect(await codeOf(attempt)).toBe('forbidden');
    }
    expect(
      await codeOf(
        site.kernel.run(
          commands.page.autosave,
          { pageId, baseRevision: 1, document: typed },
          site.visitor,
        ),
      ),
    ).toBe('forbidden');
    expect(await isLive(site, '/preise')).toBe(true);
  });

  it('another studio finds no such page', async () => {
    expect(await codeOf(site.kernel.run(commands.page.draft, { pageId }, ownerA))).toBe(
      'not_found:page',
    );
    expect(
      await codeOf(
        site.kernel.run(
          commands.page.autosave,
          { pageId, baseRevision: 0, document: toDraft(document('Fremd')) },
          ownerA,
        ),
      ),
    ).toBe('not_found:page');
    expect(
      await codeOf(site.kernel.run(commands.page.discardDraft, { pageId, revision: 1 }, ownerA)),
    ).toBe('conflict:stale_draft');
    expect(await open()).toMatchObject({ revision: 1, document: { title: 'Vom Team' } });
  });
});
