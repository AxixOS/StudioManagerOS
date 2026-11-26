/**
 * Uploaded files (ADR 0011):
 *   - what a file is and where it lies is fixed when its upload begins
 *   - nothing is "ready" without the facts a page needs
 *   - a file moves through its states one way, and only once
 *   - a studio never sees another studio's files, even by their public name
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queries, type Database } from '../src/index.ts';
import { demoPeople, demoStudios } from '../src/local/index.ts';
import { asAppUser, failureOf, INSUFFICIENT_PRIVILEGE, openDatabase } from './helpers.ts';
import { newAsset, NOW, processed, readyAssetIn } from './media-helpers.ts';

const A = demoStudios.a;
const B = demoStudios.b;
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

let db: Database;

beforeAll(() => {
  db = openDatabase();
});

afterAll(async () => {
  await db.close();
});

const readyAsset = (): Promise<queries.media.Asset> => readyAssetIn(db);

describe('the life of an uploaded file', () => {
  it('begins as an upload, and is not in the library until it arrived', async () => {
    const asset = await db.withStudio(A.id, (tx) => queries.media.insertAsset(tx, newAsset(A.id)));
    expect(asset.status).toBe('uploading');
    expect(asset.variants).toEqual([]);

    const listed = await db.withStudio(A.id, (tx) => queries.media.listAssets(tx, { limit: 50 }));
    expect(listed.map((row) => row.id)).not.toContain(asset.id);
  });

  it('can be confirmed once, and then belongs to the pipeline', async () => {
    const asset = await db.withStudio(A.id, (tx) => queries.media.insertAsset(tx, newAsset(A.id)));
    const parts = { uploadId: 'abc', parts: [{ number: 1, etag: '"e"' }] };

    const first = await db.withStudio(A.id, (tx) =>
      queries.media.markUploaded(tx, asset.id, parts, NOW),
    );
    expect(first).toMatchObject({ status: 'processing', pendingUpload: parts });

    const second = await db.withStudio(A.id, (tx) =>
      queries.media.markUploaded(tx, asset.id, null, NOW),
    );
    expect(second).toBeUndefined();
  });

  it('becomes ready with what the pipeline measured, and forgets the upload', async () => {
    const asset = await readyAsset();
    expect(asset).toMatchObject({
      status: 'ready',
      width: 3000,
      height: 2000,
      pendingUpload: null,
    });
    expect(asset.variants).toEqual(processed.variants);
  });

  it('can fail only while the pipeline has it', async () => {
    const waiting = await db.withStudio(A.id, (tx) =>
      queries.media.insertAsset(tx, newAsset(A.id)),
    );
    expect(
      await db.withStudio(A.id, (tx) => queries.media.recordFailure(tx, waiting.id, 'x', NOW)),
    ).toBeUndefined();

    await db.withStudio(A.id, (tx) => queries.media.markUploaded(tx, waiting.id, null, NOW));
    const failed = await db.withStudio(A.id, (tx) =>
      queries.media.recordFailure(tx, waiting.id, 'not_an_image', NOW),
    );
    expect(failed).toMatchObject({ status: 'failed', failure: 'not_an_image' });

    const ready = await readyAsset();
    expect(
      await db.withStudio(A.id, (tx) => queries.media.recordFailure(tx, ready.id, 'x', NOW)),
    ).toBeUndefined();
  });

  it('lists the library newest first, and continues after the last one seen', async () => {
    const older = await readyAsset();
    const newer = await db.withStudio(A.id, async (tx) => {
      // Ids are chosen by the caller and sort by time, so a later id is a newer file.
      const asset = await queries.media.insertAsset(
        tx,
        newAsset(A.id, { id: 'ffffffff-ffff-7fff-bfff-ffffffffffff' }),
      );
      await queries.media.markUploaded(tx, asset.id, null, NOW);
      return asset;
    });

    const first = await db.withStudio(A.id, (tx) => queries.media.listAssets(tx, { limit: 1 }));
    expect(first.map((row) => row.id)).toEqual([newer.id]);
    const rest = await db.withStudio(A.id, (tx) =>
      queries.media.listAssets(tx, { limit: 100, before: newer.id }),
    );
    expect(rest.map((row) => row.id)).toContain(older.id);
    expect(rest.map((row) => row.id)).not.toContain(newer.id);
  });

  it('can be removed and put back, and is out of every list in between', async () => {
    const asset = await readyAsset();
    const removed = await db.withStudio(A.id, (tx) => queries.media.removeAsset(tx, asset.id, NOW));
    expect(removed?.deletedAt).toEqual(NOW);

    await db.withStudio(A.id, async (tx) => {
      const listed = await queries.media.listAssets(tx, { limit: 100 });
      expect(listed.map((row) => row.id)).not.toContain(asset.id);
      expect(await queries.media.findAssetsByPublicId(tx, [asset.publicId])).toEqual([]);
      expect((await queries.media.listRemovedAssets(tx, 10)).map((row) => row.id)).toContain(
        asset.id,
      );
      // Removing it again changes nothing, and it cannot be described while it is gone.
      expect(await queries.media.removeAsset(tx, asset.id, NOW)).toBeUndefined();
      expect(await queries.media.describeAsset(tx, asset.id, 'A window', NOW)).toBeUndefined();
    });

    const restored = await db.withStudio(A.id, (tx) =>
      queries.media.restoreAsset(tx, asset.id, NOW),
    );
    expect(restored?.deletedAt).toBeNull();
    const found = await db.withStudio(A.id, (tx) =>
      queries.media.findAssetsByPublicId(tx, [asset.publicId]),
    );
    expect(found.map((row) => row.id)).toEqual([asset.id]);
  });
});

describe('what the database itself refuses', () => {
  it('a file marked ready without its dimensions or its sizes', async () => {
    const asset = await db.withStudio(A.id, async (tx) => {
      const row = await queries.media.insertAsset(tx, newAsset(A.id));
      await queries.media.markUploaded(tx, row.id, null, NOW);
      return row;
    });
    const attempt = (result: queries.media.Processed) => () =>
      db.withStudio(A.id, (tx) => queries.media.recordProcessed(tx, asset.id, result, NOW));

    expect(await failureOf(attempt({ ...processed, variants: [] }))).toBe(CHECK_VIOLATION);
    expect(await failureOf(attempt({ ...processed, width: 0 }))).toBe(CHECK_VIOLATION);
    // A missing value compared with anything is unknown, and an unknown check passes: so this is asked for outright.
    expect(
      await failureOf(() =>
        db.withStudio(A.id, (tx) =>
          tx.execute(
            sql`update assets set status = 'ready', variants = '[1]'::jsonb where id = ${asset.id}`,
          ),
        ),
      ),
    ).toBe(CHECK_VIOLATION);
  });

  it('a state it does not know, a failure without a reason, and a public name that is not one', async () => {
    const asset = await db.withStudio(A.id, (tx) => queries.media.insertAsset(tx, newAsset(A.id)));
    const update = (set: string) => () =>
      db.withStudio(A.id, (tx) =>
        tx.execute(sql`update assets set ${sql.raw(set)} where id = ${asset.id}`),
      );

    expect(await failureOf(update(`status = 'published'`))).toBe(CHECK_VIOLATION);
    expect(await failureOf(update(`status = 'failed'`))).toBe(CHECK_VIOLATION);
    expect(await failureOf(update(`failure = 'x'`))).toBe(CHECK_VIOLATION);
    expect(
      await failureOf(() =>
        db.withStudio(A.id, (tx) =>
          queries.media.insertAsset(tx, newAsset(A.id, { publicId: 'Not-A-Token' })),
        ),
      ),
    ).toBe(CHECK_VIOLATION);
  });

  it('two files with one public name, or one place in storage', async () => {
    const first = await db.withStudio(A.id, (tx) => queries.media.insertAsset(tx, newAsset(A.id)));
    expect(
      await failureOf(() =>
        db.withStudio(B.id, (tx) =>
          queries.media.insertAsset(tx, newAsset(B.id, { publicId: first.publicId })),
        ),
      ),
    ).toBe(UNIQUE_VIOLATION);
    expect(
      await failureOf(() =>
        db.withStudio(A.id, (tx) =>
          queries.media.insertAsset(tx, newAsset(A.id, { originalKey: first.originalKey })),
        ),
      ),
    ).toBe(UNIQUE_VIOLATION);
  });

  it('changing what a file is or where it lies', async () => {
    const asset = await readyAsset();
    // No studio is set here on purpose: a missing privilege is refused before any row is looked at.
    const attempt = (statement: string) => () =>
      asAppUser((client) => client.query(statement, [asset.id]));

    for (const column of [
      'public_id',
      'original_key',
      'file_name',
      'content_type',
      'byte_size',
      'studio_id',
      'created_by_id',
    ]) {
      expect(
        await failureOf(attempt(`update assets set ${column} = ${column} where id = $1`)),
        column,
      ).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });
});

describe('one studio and another', () => {
  it('a studio cannot find another studio’s file, by id or by its public name', async () => {
    const asset = await readyAsset();
    await db.withStudio(B.id, async (tx) => {
      expect(await queries.media.findAsset(tx, asset.id)).toBeUndefined();
      expect(await queries.media.findAssetsByPublicId(tx, [asset.publicId])).toEqual([]);
      expect(await queries.media.describeAsset(tx, asset.id, 'Mine now', NOW)).toBeUndefined();
      expect(await queries.media.removeAsset(tx, asset.id, NOW)).toBeUndefined();
    });
  });
});

describe('which pages show a file', () => {
  const blocksWith = (publicId: string): unknown[] => [
    {
      type: 'portfolio',
      id: 'work',
      images: [{ source: 'library', ref: publicId, alt: 'A window' }],
    },
  ];

  async function pageWith(path: string, versions: unknown[][], live: number | null) {
    return db.withStudio(A.id, async (tx) => {
      const page = await queries.site.insertPage(tx, {
        studioId: A.id,
        groupId: randomUUID(),
        locale: 'en',
        path,
        navOrder: null,
      });
      const saved = [];
      for (const [index, blocks] of versions.entries()) {
        saved.push(
          await queries.site.insertPageVersion(tx, {
            studioId: A.id,
            pageId: page.id,
            version: index + 1,
            schemaVersion: 1,
            title: `Page at ${path}`,
            seoTitle: null,
            seoDescription: null,
            blocks,
            createdByType: 'user',
            createdById: demoPeople.ownerA.id,
          }),
        );
      }
      if (live !== null) {
        await queries.site.setPublishedVersion(tx, page.id, saved[live - 1]?.id ?? null, NOW);
      }
      return page;
    });
  }

  it('finds the page whose live version shows it, and the page whose newest draft does', async () => {
    const asset = await readyAsset();
    const livePage = await pageWith('/shown-live', [blocksWith(asset.publicId)], 1);
    const draftPage = await pageWith('/shown-in-draft', [[], blocksWith(asset.publicId)], 1);

    const uses = await db.withStudio(A.id, (tx) => queries.media.pagesShowing(tx, asset.publicId));
    expect(uses).toEqual([
      {
        pageId: draftPage.id,
        path: '/shown-in-draft',
        title: 'Page at /shown-in-draft',
        live: false,
      },
      { pageId: livePage.id, path: '/shown-live', title: 'Page at /shown-live', live: true },
    ]);
  });

  it('counts a page once when its live and its newest version both show it', async () => {
    const asset = await readyAsset();
    const blocks = blocksWith(asset.publicId);
    const page = await pageWith('/shown-twice', [blocks, blocks], 1);
    const uses = await db.withStudio(A.id, (tx) => queries.media.pagesShowing(tx, asset.publicId));
    expect(uses).toEqual([
      { pageId: page.id, path: '/shown-twice', title: 'Page at /shown-twice', live: true },
    ]);
  });

  it('finds a page that was never published, as a draft', async () => {
    const asset = await readyAsset();
    const page = await pageWith('/never-published', [blocksWith(asset.publicId)], null);
    const uses = await db.withStudio(A.id, (tx) => queries.media.pagesShowing(tx, asset.publicId));
    expect(uses).toEqual([
      { pageId: page.id, path: '/never-published', title: 'Page at /never-published', live: false },
    ]);
  });

  it('does not count a version that is neither live nor the newest', async () => {
    const asset = await readyAsset();
    await pageWith('/shown-long-ago', [blocksWith(asset.publicId), [], []], 2);
    expect(
      await db.withStudio(A.id, (tx) => queries.media.pagesShowing(tx, asset.publicId)),
    ).toEqual([]);
  });

  it('never looks into another studio’s pages', async () => {
    const asset = await readyAsset();
    await pageWith('/shown-to-a-only', [blocksWith(asset.publicId)], 1);
    expect(
      await db.withStudio(B.id, (tx) => queries.media.pagesShowing(tx, asset.publicId)),
    ).toEqual([]);
  });
});
