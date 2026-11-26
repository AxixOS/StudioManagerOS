/**
 * The photographs in a site map, through the commands and against Postgres:
 *   - every photograph a live page shows is named once under that page, by its largest size
 *   - a drawn demo picture is no photograph, and a draft's photograph is not public yet
 *   - what is named holds no id and no file name, and belongs to this studio only
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Image } from '../src/site/domain/index.ts';
import { sampleBlocks } from '../src/testing/index.ts';
import { gallery, readyPhoto, run } from './media-helpers.ts';
import { createPage, createSiteHarness, publish, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let other: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('site-map-one');
  other = await createSiteHarness('site-map-two');
});

afterAll(async () => {
  await site.close();
  await other.close();
});

const fromLibrary = (photo: { ref: string }, alt: string): Image => ({
  source: 'library',
  ref: photo.ref,
  alt,
});

/** Where the largest size of a photograph lies, as the library tells its owner. */
const largest = (photo: Awaited<ReturnType<typeof readyPhoto>>): string =>
  photo.picture?.variants.find((variant) => variant.format === 'webp' && variant.width === 2400)
    ?.path ?? 'no such size';

const mapOf = async (studio: SiteHarness) =>
  run(studio.kernel.run(commands.site.viewMap, {}, studio.visitor));

describe('the photographs in a site map', () => {
  it('are those every live page shows: once each, in the page’s order, by the largest size', async () => {
    const window = await readyPhoto(site, 'A north window');
    const stairs = await readyPhoto(site, 'A staircase');
    const pageId = await createPage(site, {
      path: '/arbeiten',
      title: 'Arbeiten',
      document: {
        blocks: [
          // The same photograph twice on one page is one photograph.
          { ...sampleBlocks['image-text'], image: fromLibrary(stairs, 'A staircase') },
          gallery([
            ...sampleBlocks.portfolio.images,
            fromLibrary(window, 'A north window'),
            fromLibrary(stairs, 'The staircase again'),
          ]),
        ],
      },
    });
    await publish(site, pageId);
    // A second live page shows one of them too, and a page of words shows none.
    const second = await createPage(site, {
      path: '/atelier',
      title: 'Atelier',
      document: { blocks: [gallery([fromLibrary(window, 'A north window')])] },
    });
    await publish(site, second);
    await publish(site, await createPage(site, { path: '/kontakt', title: 'Kontakt' }));

    const map = await mapOf(site);
    const photographs = Object.fromEntries(map.pages.map((page) => [page.path, page.photographs]));
    expect(photographs).toEqual({
      // The drawn pictures of the gallery are not photographs of the studio.
      '/arbeiten': [largest(stairs), largest(window)],
      '/atelier': [largest(window)],
      '/kontakt': [],
    });
    expect(largest(window)).toMatch(/\.webp$/);
  });

  it('never name a photograph that only a draft shows', async () => {
    const unpublished = await readyPhoto(site, 'Not public yet');
    await createPage(site, {
      path: '/entwurf',
      title: 'Entwurf',
      document: { blocks: [gallery([fromLibrary(unpublished, 'Not public yet')])] },
    });
    // A live page whose newer draft adds the photograph still shows the live version.
    const pageId = await createPage(site, { path: '/preise', title: 'Preise' });
    await publish(site, pageId);
    await run(
      site.kernel.run(
        commands.page.saveDraft,
        {
          pageId,
          baseVersion: 1,
          document: {
            title: 'Preise',
            seoTitle: null,
            seoDescription: null,
            blocks: [gallery([fromLibrary(unpublished, 'Not public yet')])],
          },
        },
        site.owner,
      ),
    );

    const map = await mapOf(site);
    expect(map.pages.map((page) => page.path)).not.toContain('/entwurf');
    expect(map.pages.find((page) => page.path === '/preise')?.photographs).toEqual([]);
    expect(JSON.stringify(map)).not.toContain(largest(unpublished));

    await publish(site, pageId, 2);
    expect((await mapOf(site)).pages.find((page) => page.path === '/preise')?.photographs).toEqual([
      largest(unpublished),
    ]);
  });

  it('hold no id and no file name, and never another studio’s photograph', async () => {
    const mine = await readyPhoto(site, 'Mine');
    const theirs = await readyPhoto(other, 'Theirs');
    for (const [studio, photo, path] of [
      [site, mine, '/meins'],
      [other, theirs, '/ihres'],
    ] as const) {
      const pageId = await createPage(studio, {
        path,
        title: 'Bilder',
        document: { blocks: [gallery([fromLibrary(photo, 'A photograph')])] },
      });
      await publish(studio, pageId);
    }

    const told = JSON.stringify(await mapOf(site));
    expect(told).toContain(largest(mine));
    expect(told).not.toContain(largest(theirs));
    for (const secret of [mine.id, site.studioId, 'north-window', 'studios/']) {
      expect(told).not.toContain(secret);
    }
    expect(told).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect((await mapOf(other)).pages.map((page) => page.photographs)).toEqual([[largest(theirs)]]);
  });
});
