/**
 * Erasing an uploaded file for good (ADR 0035):
 *   - a file's row can go only after somebody decided to erase the file
 *   - that decision is the point of no return, and needs the file to be removed first
 *   - the daily sweep is told which studios have overdue files, and nothing else
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queries, type Database } from '../src/index.ts';
import { demoPeople, demoStudios } from '../src/local/index.ts';
import { failureOf, openDatabase } from './helpers.ts';
import { newAsset, NOW, processed, readyAssetIn } from './media-helpers.ts';

const A = demoStudios.a;
const B = demoStudios.b;
const CHECK_VIOLATION = '23514';

let db: Database;

beforeAll(() => {
  db = openDatabase();
});

afterAll(async () => {
  await db.close();
});

const readyAsset = (): Promise<queries.media.Asset> => readyAssetIn(db);

describe('what the database itself refuses', () => {
  it('deleting the row of a file nobody decided to erase: the statement finds nothing', async () => {
    const asset = await readyAsset();
    const removed = await db.withStudio(A.id, async (tx) => {
      await queries.media.removeAsset(tx, asset.id, NOW);
      const result = await tx.execute(sql`delete from assets where id = ${asset.id} returning id`);
      return result.rows;
    });
    expect(removed).toEqual([]);
    expect(await db.withStudio(A.id, (tx) => queries.media.findAsset(tx, asset.id))).toBeDefined();
  });

  it('marking a file as on its way out that was never removed', async () => {
    const asset = await readyAsset();
    expect(
      await failureOf(() =>
        db.withStudio(A.id, (tx) =>
          tx.execute(sql`update assets set erasing_since = now() where id = ${asset.id}`),
        ),
      ),
    ).toBe(CHECK_VIOLATION);
  });
});

describe('erasing a file for good', () => {
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  const later = (ms: number): Date => new Date(NOW.getTime() + ms);

  it('needs the file to be removed first, and can be decided only once', async () => {
    const asset = await readyAsset();
    await db.withStudio(A.id, async (tx) => {
      expect(await queries.media.markErasing(tx, asset.id, NOW)).toBeUndefined();
      await queries.media.removeAsset(tx, asset.id, NOW);
      expect(await queries.media.markErasing(tx, asset.id, later(1000))).toMatchObject({
        erasingSince: later(1000),
      });
      expect(await queries.media.markErasing(tx, asset.id, later(2000))).toBeUndefined();
    });
  });

  it('is the point of no return: the file cannot be put back and has left the list of removed files', async () => {
    const asset = await readyAsset();
    await db.withStudio(A.id, async (tx) => {
      await queries.media.removeAsset(tx, asset.id, NOW);
      await queries.media.markErasing(tx, asset.id, NOW);
      expect(await queries.media.restoreAsset(tx, asset.id, NOW)).toBeUndefined();
      const removed = await queries.media.listRemovedAssets(tx, 100);
      expect(removed.map((row) => row.id)).not.toContain(asset.id);
    });
  });

  it('lets the row go once it is marked, and only in its own studio', async () => {
    const asset = await readyAsset();
    await db.withStudio(A.id, async (tx) => {
      await queries.media.removeAsset(tx, asset.id, NOW);
      expect(await queries.media.deleteErased(tx, asset.id)).toBe(false);
      await queries.media.markErasing(tx, asset.id, NOW);
    });
    expect(await db.withStudio(B.id, (tx) => queries.media.deleteErased(tx, asset.id))).toBe(false);
    expect(await db.withStudio(A.id, (tx) => queries.media.deleteErased(tx, asset.id))).toBe(true);
    expect(
      await db.withStudio(A.id, (tx) => queries.media.findAsset(tx, asset.id)),
    ).toBeUndefined();
  });

  it('marks what is overdue: a file removed long enough ago, and an upload that never arrived', async () => {
    const [kept, old, abandoned, fresh] = await db.withStudio(B.id, async (tx) => {
      const make = () =>
        queries.media.insertAsset(tx, { ...newAsset(B.id), createdById: demoPeople.ownerB.id });
      const finish = async (asset: queries.media.Asset) => {
        await queries.media.markUploaded(tx, asset.id, null, NOW);
        await queries.media.recordProcessed(tx, asset.id, processed, NOW);
      };
      const removedToday = await make();
      await finish(removedToday);
      await queries.media.removeAsset(tx, removedToday.id, later(WEEK - 1000));
      const removedLongAgo = await make();
      await finish(removedLongAgo);
      await queries.media.removeAsset(tx, removedLongAgo.id, NOW);
      // Two uploads that never arrived.
      return [removedToday, removedLongAgo, await make(), await make()];
    });

    // Asked a week later: only the file removed a week ago is due. Uploads count from when they began.
    const at = later(WEEK);
    const marked = await db.withStudio(B.id, (tx) =>
      queries.media.markOverdue(
        tx,
        { removedBefore: NOW, begunBefore: new Date('2000-01-01T00:00:00Z') },
        at,
        100,
      ),
    );
    expect(marked.map((row) => row.id)).toEqual([old.id]);
    expect(marked[0]).toMatchObject({ erasingSince: at, deletedAt: NOW });

    // An upload's age is its `created_at`, which only the database sets, from its own clock.
    // Asked with a moment after both began: they are given up, and count as removed from now.
    const afterTheyBegan = new Date(Date.now() + 60_000);
    const givenUp = await db.withStudio(B.id, (tx) =>
      queries.media.markOverdue(
        tx,
        { removedBefore: new Date('2000-01-01T00:00:00Z'), begunBefore: afterTheyBegan },
        at,
        100,
      ),
    );
    // (Other tests leave unfinished uploads in this studio too; they are given up with these.)
    const ids = givenUp.map((row) => row.id);
    expect(ids).toContain(abandoned.id);
    expect(ids).toContain(fresh.id);
    expect(ids).not.toContain(kept.id);
    for (const row of givenUp) expect(row).toMatchObject({ erasingSince: at, deletedAt: at });

    // Nothing is marked twice, and the file removed a moment ago is still there to put back.
    const again = await db.withStudio(B.id, (tx) =>
      queries.media.markOverdue(tx, { removedBefore: NOW, begunBefore: afterTheyBegan }, at, 100),
    );
    expect(again).toEqual([]);
    const restored = await db.withStudio(B.id, (tx) => queries.media.restoreAsset(tx, kept.id, at));
    expect(restored?.deletedAt).toBeNull();
  });

  it('the sweep asks which studios have overdue files, and is told ids only', async () => {
    const asset = await readyAsset();
    await db.withStudio(A.id, (tx) => queries.media.removeAsset(tx, asset.id, NOW));
    const never = new Date('2000-01-01T00:00:00Z');

    const ask = (removedBefore: Date, markedBefore: Date = never) =>
      db.assetsDueScopes({ removedBefore, begunBefore: never, markedBefore });

    expect(await ask(later(-1000))).not.toContain(A.id);
    const due = await ask(NOW);
    expect(due).toContain(A.id);
    expect(new Set(due).size).toBe(due.length);

    // Once the file is marked it is no longer overdue. It comes up again only if
    // it is still there long after: then the job that erases it did not finish.
    await db.withStudio(A.id, (tx) => queries.media.markErasing(tx, asset.id, NOW));
    expect(await ask(later(-1000))).not.toContain(A.id);
    expect(await ask(later(-1000), NOW)).toContain(A.id);
    const still = await db.withStudio(A.id, (tx) => queries.media.listStillErasing(tx, NOW, 100));
    expect(still.map((row) => row.id)).toContain(asset.id);
    const earlier = await db.withStudio(A.id, (tx) =>
      queries.media.listStillErasing(tx, later(-1000), 100),
    );
    expect(earlier.map((row) => row.id)).not.toContain(asset.id);

    await db.withStudio(A.id, (tx) => queries.media.deleteErased(tx, asset.id));
    const gone = await db.withStudio(A.id, (tx) => queries.media.listStillErasing(tx, NOW, 100));
    expect(gone.map((row) => row.id)).not.toContain(asset.id);
  });
});
