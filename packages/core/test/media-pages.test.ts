/**
 * Photographs on pages, through the commands and against Postgres:
 *   - a photograph reaches a gallery as a draft, and the public after publishing
 *   - a page is never saved or published with a picture the library cannot show
 *   - a photograph a page shows cannot leave the library
 *   - what the public is told about a picture holds no id and no file name
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Image } from '../src/site/domain/index.ts';
import { sampleBlocks } from '../src/testing/index.ts';
import { codeOf, sql } from './helpers.ts';
import { begin, gallery, readyPhoto, run } from './media-helpers.ts';
import { createPage, createSiteHarness, publish, view, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let other: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('media-pages-one');
  other = await createSiteHarness('media-pages-two');
});

afterAll(async () => {
  await site.close();
  await other.close();
});

describe('photographs on a page', () => {
  it('reach a gallery as a new draft, and the public only after publishing', async () => {
    const pageId = await createPage(site, {
      path: '/arbeiten',
      title: 'Arbeiten',
      document: { blocks: [gallery()] },
    });
    await publish(site, pageId);
    const first = await readyPhoto(site, 'A north window');
    const second = await readyPhoto(site, 'A staircase');

    const galleries = await run(site.kernel.run(commands.page.galleries, {}, site.staff));
    expect(galleries.galleries).toContainEqual({
      pageId,
      path: '/arbeiten',
      locale: 'de',
      title: 'Arbeiten',
      version: 1,
      blockId: 'work',
      heading: 'Recent work',
      pictures: 3,
    });

    const added = await run(
      site.kernel.run(
        commands.page.addPictures,
        { pageId, blockId: 'work', baseVersion: 1, assetIds: [first.id, second.id] },
        site.staff,
      ),
    );
    expect(added).toEqual({ pageId, version: 2, added: 2, draft: false });

    // The public still sees version 1.
    let live = await view(site, '/arbeiten');
    expect(live.page.pictures).toEqual({});
    await publish(site, pageId, 2);
    live = await view(site, '/arbeiten');

    const block = live.page.blocks[0];
    if (block?.type !== 'portfolio') throw new Error('Expected the gallery.');
    expect(block.images.slice(3)).toEqual([
      { source: 'library', ref: first.ref, alt: 'A north window' },
      { source: 'library', ref: second.ref, alt: 'A staircase' },
    ]);
    expect(Object.keys(live.page.pictures).sort()).toEqual([first.ref, second.ref].sort());
    expect(live.page.pictures[first.ref]).toEqual(first.picture);

    // Nothing internal is in what the public is told: no id, no file name, nothing of the original.
    const told = JSON.stringify(live);
    for (const secret of [first.id, second.id, 'north-window', 'studios/', site.studioId]) {
      expect(told).not.toContain(secret);
    }
  });

  it('adds photographs in the order they were uploaded, whatever order they were chosen in', async () => {
    const pageId = await createPage(site, {
      path: '/reihenfolge',
      title: 'Reihenfolge',
      document: { blocks: [gallery()] },
    });
    const first = await readyPhoto(site, 'The first of the series');
    const second = await readyPhoto(site, 'The second');
    const third = await readyPhoto(site, 'The third');
    await run(
      site.kernel.run(
        commands.page.addPictures,
        { pageId, blockId: 'work', baseVersion: 1, assetIds: [third.id, first.id, second.id] },
        site.owner,
      ),
    );
    const latest = await run(site.kernel.run(commands.page.get, { pageId }, site.owner));
    const block = latest.document.blocks[0];
    if (block?.type !== 'portfolio') throw new Error('Expected the gallery.');
    expect(block.images.slice(3).map((image) => image.alt)).toEqual([
      'The first of the series',
      'The second',
      'The third',
    ]);
  });

  it('join what somebody is typing when the page has a working copy, and cut no version', async () => {
    const pageId = await createPage(site, {
      path: '/in-arbeit',
      title: 'In Arbeit',
      document: { blocks: [gallery()] },
    });
    const door = await readyPhoto(site, 'A door');
    const opened = await run(site.kernel.run(commands.page.draft, { pageId }, site.owner));
    await run(
      site.kernel.run(
        commands.page.autosave,
        { pageId, baseRevision: 0, document: { ...opened.document, title: 'In Arbeit, neu' } },
        site.owner,
      ),
    );

    const add = () =>
      site.kernel.run(
        commands.page.addPictures,
        { pageId, blockId: 'work', baseVersion: 1, assetIds: [door.id] },
        site.staff,
      );
    expect(await run(add())).toEqual({ pageId, version: 1, added: 1, draft: true });

    const typed = await run(site.kernel.run(commands.page.draft, { pageId }, site.owner));
    expect(typed).toMatchObject({ revision: 2, version: 1, document: { title: 'In Arbeit, neu' } });
    expect((typed.document.blocks[0]?.images as unknown[]).slice(3)).toEqual([
      { source: 'library', ref: door.ref, alt: 'A door' },
    ]);
    const galleries = await run(site.kernel.run(commands.page.galleries, {}, site.staff));
    expect(galleries.galleries).toContainEqual(
      expect.objectContaining({ pageId, version: 1, blockId: 'work', pictures: 4 }),
    );
    expect(await codeOf(add())).toBe('conflict:already_shown');
    expect((await run(site.kernel.run(commands.page.get, { pageId }, site.owner))).version).toBe(1);
  });

  it('adds a photograph once, however often it is chosen', async () => {
    const pageId = await createPage(site, {
      path: '/einmal',
      title: 'Einmal',
      document: { blocks: [gallery()] },
    });
    const first = await readyPhoto(site);
    const second = await readyPhoto(site);
    const add = (baseVersion: number, assetIds: string[]) =>
      site.kernel.run(
        commands.page.addPictures,
        { pageId, blockId: 'work', baseVersion, assetIds },
        site.owner,
      );

    expect((await run(add(1, [first.id, first.id]))).added).toBe(1);
    // One of the two is new: only that one is added.
    expect((await run(add(2, [first.id, second.id]))).added).toBe(1);
    expect(await codeOf(add(3, [first.id, second.id]))).toBe('conflict:already_shown');
    // Somebody else saved in between.
    expect(await codeOf(add(1, [second.id]))).toBe('conflict:stale_version');
  });

  it('refuses what could not be shown properly', async () => {
    const pageId = await createPage(site, {
      path: '/streng',
      title: 'Streng',
      document: { blocks: [gallery(), sampleBlocks.faq] },
    });
    const add = (blockId: string, assetIds: string[], as = site.owner) =>
      codeOf(
        site.kernel.run(
          commands.page.addPictures,
          { pageId, blockId, baseVersion: 1, assetIds },
          as,
        ),
      );
    const described = await readyPhoto(site);
    const undescribed = await readyPhoto(site, null);
    const unfinished = await begin(site);
    const foreign = await readyPhoto(other);

    expect(await add('work', [undescribed.id])).toBe('conflict:alt_missing');
    expect(await add('work', [unfinished.assetId])).toBe('conflict:picture_not_ready');
    expect(await add('work', [foreign.id])).toBe('not_found:asset');
    expect(await add(sampleBlocks.faq.id, [described.id])).toBe('conflict:not_a_gallery');
    expect(await add('nowhere', [described.id])).toBe('not_found:block');
    expect(await add('work', [described.id], site.assistant)).toBe('forbidden');
    // One bad photograph in the list, and nothing is added.
    expect(await add('work', [described.id, undescribed.id])).toBe('conflict:alt_missing');
    const latest = await run(site.kernel.run(commands.page.get, { pageId }, site.owner));
    expect(latest.version).toBe(1);
  });

  it('never holds more than a gallery may', async () => {
    const full = Array.from({ length: 60 }, (): Image => ({
      source: 'demo',
      name: 'sun-square',
      alt: 'A low sun over hills',
    }));
    const pageId = await createPage(site, {
      path: '/voll',
      title: 'Voll',
      document: { blocks: [gallery(full)] },
    });
    const asset = await readyPhoto(site);
    expect(
      await codeOf(
        site.kernel.run(
          commands.page.addPictures,
          { pageId, blockId: 'work', baseVersion: 1, assetIds: [asset.id] },
          site.owner,
        ),
      ),
    ).toBe('conflict:gallery_full');
  });
});

describe('a picture the library cannot show', () => {
  const withPicture = (ref: string) => ({
    blocks: [gallery([{ source: 'library', ref, alt: 'A photograph' }])],
  });

  it('cannot be saved into a page: unknown, unfinished or another studio’s', async () => {
    const foreign = await readyPhoto(other);
    const unfinished = await begin(site);
    const [row] = await sql<{ public_id: string }>(`select public_id from assets where id = $1`, [
      unfinished.assetId,
    ]);
    const pageId = await createPage(site, { path: '/luecke', title: 'Lücke' });
    const save = (ref: string) =>
      codeOf(
        site.kernel.run(
          commands.page.saveDraft,
          {
            pageId,
            baseVersion: 1,
            document: { title: 'Lücke', seoTitle: null, seoDescription: null, ...withPicture(ref) },
          },
          site.owner,
        ),
      );

    expect(await save('0'.repeat(32))).toBe('conflict:unknown_picture');
    expect(await save(foreign.ref)).toBe('conflict:unknown_picture');
    expect(await save(row?.public_id ?? '')).toBe('conflict:unknown_picture');
    expect(await save((await readyPhoto(site)).ref)).toBe('resolved');
  });

  it('cannot be made into a new page either', async () => {
    expect(
      await codeOf(
        site.kernel.run(
          commands.page.create,
          {
            locale: 'de',
            path: '/neu-mit-luecke',
            navOrder: null,
            document: {
              title: 'Neu',
              seoTitle: null,
              seoDescription: null,
              ...withPicture('f'.repeat(32)),
            },
          },
          site.owner,
        ),
      ),
    ).toBe('conflict:unknown_picture');
  });

  it('keeps a photograph in the library while a page shows it, live or as its newest draft', async () => {
    const shownLive = await readyPhoto(site);
    const shownInDraft = await readyPhoto(site);
    const livePage = await createPage(site, {
      path: '/gezeigt',
      title: 'Gezeigt',
      document: withPicture(shownLive.ref),
    });
    await publish(site, livePage);
    await createPage(site, {
      path: '/entwurf',
      title: 'Entwurf',
      document: withPicture(shownInDraft.ref),
    });
    const remove = (assetId: string) =>
      codeOf(site.kernel.run(commands.asset.remove, { assetId }, site.owner));

    expect(await remove(shownLive.id)).toBe('conflict:in_use');
    expect(await remove(shownInDraft.id)).toBe('conflict:in_use');

    const { uses } = await run(
      site.kernel.run(commands.asset.get, { assetId: shownLive.id }, site.owner),
    );
    expect(uses).toEqual([{ path: '/gezeigt', title: 'Gezeigt', live: true }]);
  });

  it('stops an older version from being published once its photograph has left', async () => {
    const asset = await readyPhoto(site);
    const pageId = await createPage(site, {
      path: '/frueher',
      title: 'Früher',
      document: withPicture(asset.ref),
    });
    // A newer version without the photograph, which goes live.
    await run(
      site.kernel.run(
        commands.page.saveDraft,
        {
          pageId,
          baseVersion: 1,
          document: { title: 'Früher', seoTitle: null, seoDescription: null, blocks: [gallery()] },
        },
        site.owner,
      ),
    );
    await publish(site, pageId, 2);

    // Now neither the live nor the newest version shows it, so it may leave.
    await run(site.kernel.run(commands.asset.remove, { assetId: asset.id }, site.owner));
    expect(
      await codeOf(site.kernel.run(commands.page.publish, { pageId, version: 1 }, site.owner)),
    ).toBe('conflict:unknown_picture');

    // Put back, the older version can be published again: the undo still works.
    await run(site.kernel.run(commands.asset.restore, { assetId: asset.id }, site.owner));
    await publish(site, pageId, 1);
    expect((await view(site, '/frueher')).page.pictures[asset.ref]).toEqual(asset.picture);
  });
});
