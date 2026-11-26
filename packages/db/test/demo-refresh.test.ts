/**
 * A development database outlives the demo content it was seeded with. Run
 * again, the seed brings a demo page up to date, but only while the seed is the
 * page's only author: a page a person has saved a version of is theirs.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queries, type Database } from '../src/index.ts';
import {
  demoPeople,
  demoStudios,
  isOutOfDate,
  refreshDemoPages,
  SEED,
  SEED_PHOTOGRAPHS,
  withPhotographs,
  type DemoPage,
  type WrittenVersion,
} from '../src/local/index.ts';
import { openDatabase } from './helpers.ts';

const B = demoStudios.b;

const page: DemoPage = {
  key: 'refresh',
  locale: 'en',
  path: '/seed-refresh',
  navOrder: null,
  title: 'Sessions',
  seoTitle: null,
  seoDescription: 'What we photograph.',
  blocks: [
    {
      type: 'hero',
      id: 'top',
      heading: 'Sessions',
      actions: [],
      image: { source: 'demo', name: 'dunes-wide', alt: 'Dunes in evening light' },
    },
  ],
};
const reworded: DemoPage = {
  ...page,
  blocks: [{ ...page.blocks[0], heading: 'Sessions and prices' }],
};

const content = ({ title, seoTitle, seoDescription, blocks }: DemoPage) => ({
  title,
  seoTitle,
  seoDescription,
  blocks,
});
const bySeed = (written: DemoPage, as: string = SEED): WrittenVersion => ({
  ...content(written),
  createdByType: 'system',
  createdById: as,
});
const byAPerson = (written: DemoPage): WrittenVersion => ({
  ...content(written),
  createdByType: 'user',
  createdById: demoPeople.ownerB.id,
});
/** The page as it is after `pnpm demo:photos`: a photograph where the drawing was. */
const dressed = (written: DemoPage): DemoPage => ({
  ...written,
  blocks: withPhotographs(
    written.blocks,
    'en',
    new Map([['dunes-wide', { ref: 'a'.repeat(32), alt: { en: 'A family running' } }]]),
  ) as Record<string, unknown>[],
});

describe('whether the seed writes a demo page again', () => {
  it('leaves a page alone that says what the demo content says', () => {
    expect(isOutOfDate([bySeed(page)], page)).toBe(false);
  });

  it('does not take the order the database returns keys in for a change', () => {
    const [hero] = page.blocks;
    const reordered = Object.fromEntries(Object.entries(hero ?? {}).reverse());
    expect(isOutOfDate([bySeed({ ...page, blocks: [reordered] })], page)).toBe(false);
  });

  it('writes a page again whose demo content has changed', () => {
    expect(isOutOfDate([bySeed(page)], reworded)).toBe(true);
    expect(isOutOfDate([bySeed(page)], { ...page, seoDescription: 'New words.' })).toBe(true);
  });

  it('does not take photographs in place of the drawings for a change', () => {
    const versions = [bySeed(dressed(page), SEED_PHOTOGRAPHS), bySeed(page)];
    expect(isOutOfDate(versions, page)).toBe(false);
    expect(isOutOfDate(versions, reworded)).toBe(true);
  });

  it('never writes over a page a person has saved a version of', () => {
    expect(isOutOfDate([byAPerson(page), bySeed(page)], reworded)).toBe(false);
    expect(isOutOfDate([bySeed(page), byAPerson(page)], reworded)).toBe(false);
  });
});

describe('the seed, run again on a database that was seeded earlier', () => {
  let db: Database;
  let pageId: string;

  const refresh = (demo: DemoPage): Promise<number> =>
    db.withStudio(B.id, (tx) => refreshDemoPages(tx, B.id, [demo], new Date()));
  const live = () => db.withStudio(B.id, (tx) => queries.site.findPublishedPage(tx, page.path));

  beforeAll(async () => {
    db = openDatabase();
    // A page as the seed first wrote it.
    await db.withStudio(B.id, async (tx) => {
      const row = await queries.site.insertPage(tx, {
        studioId: B.id,
        groupId: randomUUID(),
        locale: page.locale,
        path: page.path,
        navOrder: null,
      });
      pageId = row.id;
      const first = await queries.site.insertPageVersion(tx, {
        studioId: B.id,
        pageId,
        version: 1,
        schemaVersion: 1,
        ...content(page),
        createdByType: 'system',
        createdById: SEED,
      });
      await queries.site.setPublishedVersion(tx, pageId, first.id, new Date());
    });
  });

  afterAll(async () => {
    await db.close();
  });

  it('changes nothing while the demo content is the same', async () => {
    expect(await refresh(page)).toBe(0);
    expect((await live())?.version.version).toBe(1);
  });

  it('writes changed demo content as a new version, live at once, and only once', async () => {
    expect(await refresh(reworded)).toBe(1);
    expect(await refresh(reworded)).toBe(0);
    const now = await live();
    expect(now?.version).toMatchObject({ version: 2, createdById: SEED });
    expect(now?.version.blocks).toEqual(reworded.blocks);
  });

  it('leaves a page alone once a person has saved a version of it', async () => {
    await db.withStudio(B.id, (tx) =>
      queries.site.insertPageVersion(tx, {
        studioId: B.id,
        pageId,
        version: 3,
        schemaVersion: 1,
        ...content(reworded),
        title: 'My own title',
        createdByType: 'user',
        createdById: demoPeople.ownerB.id,
      }),
    );
    expect(await refresh(page)).toBe(0);
    expect((await live())?.version.version).toBe(2);
  });

  it('does not put a page back online that was taken offline', async () => {
    const offline: DemoPage = { ...page, path: '/seed-refresh-offline' };
    await db.withStudio(B.id, async (tx) => {
      const row = await queries.site.insertPage(tx, {
        studioId: B.id,
        groupId: randomUUID(),
        locale: offline.locale,
        path: offline.path,
        navOrder: null,
      });
      await queries.site.insertPageVersion(tx, {
        studioId: B.id,
        pageId: row.id,
        version: 1,
        schemaVersion: 1,
        ...content(offline),
        createdByType: 'system',
        createdById: SEED,
      });
    });
    const changed = await db.withStudio(B.id, (tx) =>
      refreshDemoPages(tx, B.id, [{ ...reworded, path: offline.path }], new Date()),
    );
    expect(changed).toBe(0);
  });
});

describe('a demo page the studio does not have yet', () => {
  let db: Database;
  const grown: DemoPage = { ...page, key: 'grown', kind: 'post', path: '/seed-grown' };

  beforeAll(() => {
    db = openDatabase();
  });

  afterAll(async () => {
    await db.close();
  });

  const refresh = (demo: DemoPage): Promise<number> =>
    db.withStudio(B.id, (tx) => refreshDemoPages(tx, B.id, [demo], new Date()));

  it('is added, live, with the kind it was written with, and only once', async () => {
    expect(await refresh(grown)).toBe(1);
    const added = await db.withStudio(B.id, (tx) => queries.site.findPublishedPage(tx, grown.path));
    expect(added?.page.kind).toBe('post');
    expect(added?.version).toMatchObject({ title: grown.title, createdById: SEED });
    expect(await refresh(grown)).toBe(0);
  });

  it('is not added where a person made an address lead somewhere else', async () => {
    const moved = { ...grown, key: 'moved', path: '/seed-moved' };
    await db.withStudio(B.id, (tx) =>
      queries.redirects.insertRedirect(tx, {
        studioId: B.id,
        fromPath: moved.path,
        toPath: grown.path,
        reason: 'added',
        createdByType: 'user',
        createdById: demoPeople.ownerB.id,
      }),
    );
    expect(await refresh(moved)).toBe(0);
    expect(
      await db.withStudio(B.id, (tx) => queries.site.findPageByPath(tx, moved.path)),
    ).toBeUndefined();
  });

  it('is not added when it is a translation: those come with the first seed only', async () => {
    const translated = {
      ...grown,
      key: 'translated',
      path: '/seed-translated',
      translationOf: 'x',
    };
    expect(await refresh(translated)).toBe(0);
  });
});
