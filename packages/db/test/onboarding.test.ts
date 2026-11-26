/**
 * The tables of Phase 5 (ADRs 0015, 0036):
 *   - a run ends once, and a refusal always says why
 *   - the progress feed keeps its order, and neither it nor the usage ledger can be rewritten
 *   - a service's price is whole or absent, never a zero that means "unknown"
 *   - a lead source appears once per studio, and a preview link always has an end
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queries, type Database } from '../src/index.ts';
import { demoPeople, demoStudios } from '../src/local/index.ts';
import { asAppUser, failureOf, INSUFFICIENT_PRIVILEGE, openDatabase } from './helpers.ts';

const A = demoStudios.a;
const B = demoStudios.b;
const CHECK_VIOLATION = '23514';
const NOW = new Date('2026-11-15T12:00:00Z');
const later = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1000);

let db: Database;

beforeAll(() => {
  db = openDatabase();
});

afterAll(async () => {
  await db.close();
});

const newRun = (studioId: string = A.id) =>
  db.withStudio(studioId, (tx) =>
    queries.onboarding.insertRun(tx, {
      studioId,
      sourceUrl: 'https://old-site.example/',
      createdByType: 'user',
      createdById: demoPeople.ownerA.id,
      now: NOW,
    }),
  );

describe('an attempt to read a studio’s old website', () => {
  it('begins queued, moves on, and ends once', async () => {
    const run = await newRun();
    expect(run).toMatchObject({ status: 'queued', refusal: null, finishedAt: null });

    const advance = (status: Parameters<typeof queries.onboarding.advanceRun>[2], at: Date) =>
      db.withStudio(A.id, (tx) => queries.onboarding.advanceRun(tx, run.id, status, at));
    expect(await advance({ status: 'reading' }, later(1))).toMatchObject({ status: 'reading' });
    const ready = await advance({ status: 'ready', summary: { pages: 3 } }, later(60));
    expect(ready).toMatchObject({ status: 'ready', finishedAt: later(60), summary: { pages: 3 } });

    // A late step of a retried job cannot reopen it, or turn a result into a refusal.
    expect(await advance({ status: 'composing' }, later(61))).toBeUndefined();
    expect(await advance({ status: 'refused', refusal: 'unreachable' }, later(62))).toBeUndefined();
    const stored = await db.withStudio(A.id, (tx) => queries.onboarding.findRun(tx, run.id));
    expect(stored).toMatchObject({ status: 'ready', refusal: null });
  });

  it('says why when it is refused, and counts as an attempt all the same', async () => {
    const before = await db.withStudio(A.id, (tx) => queries.onboarding.countRuns(tx));
    const run = await newRun();
    const refused = await db.withStudio(A.id, (tx) =>
      queries.onboarding.advanceRun(tx, run.id, { status: 'refused', refusal: 'robots' }, NOW),
    );
    expect(refused).toMatchObject({ status: 'refused', refusal: 'robots', finishedAt: NOW });
    expect(await db.withStudio(A.id, (tx) => queries.onboarding.countRuns(tx))).toBe(before + 1);
    expect((await db.withStudio(A.id, (tx) => queries.onboarding.latestRun(tx)))?.id).toBe(run.id);
  });

  it('cannot be refused without a reason, or finished while still under way', async () => {
    const run = await newRun();
    const tamper = (statement: ReturnType<typeof sql>) => () =>
      db.withStudio(A.id, (tx) => tx.execute(statement));
    expect(
      await failureOf(
        tamper(sql`update onboarding_runs set status = 'refused' where id = ${run.id}`),
      ),
    ).toBe(CHECK_VIOLATION);
    expect(
      await failureOf(
        tamper(sql`update onboarding_runs set finished_at = now() where id = ${run.id}`),
      ),
    ).toBe(CHECK_VIOLATION);
    expect(
      await failureOf(
        tamper(sql`update onboarding_runs set status = 'dreaming' where id = ${run.id}`),
      ),
    ).toBe(CHECK_VIOLATION);
  });

  it('keeps the address it was given, and who asked', async () => {
    const run = await newRun();
    const attempt = (column: string) => () =>
      asAppUser((client) =>
        client.query(`update onboarding_runs set ${column} = ${column} where id = $1`, [run.id]),
      );
    for (const column of ['source_url', 'studio_id', 'created_by_id', 'created_at']) {
      expect(await failureOf(attempt(column)), column).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });
});

describe('the progress feed and the pages that were read', () => {
  it('numbers its lines in the order they were written', async () => {
    const run = await newRun();
    const other = await newRun();
    await db.withStudio(A.id, async (tx) => {
      const add = (runId: string, code: string, facts: Record<string, unknown> = {}) =>
        queries.onboarding.appendEvent(tx, { studioId: A.id, runId, code, facts });
      await add(run.id, 'reading');
      await add(other.id, 'reading');
      await add(run.id, 'read', { pages: 4 });
      await add(run.id, 'services', { names: ['Familie', 'Business'] });
    });
    const feed = await db.withStudio(A.id, (tx) => queries.onboarding.listEvents(tx, run.id));
    expect(feed.map((line) => [line.seq, line.code])).toEqual([
      [1, 'reading'],
      [2, 'read'],
      [3, 'services'],
    ]);
    expect(feed[1]?.facts).toEqual({ pages: 4 });
  });

  it('cannot be rewritten: not a line of the feed, not a page, not a usage entry', async () => {
    const attempt = (statement: string) => () => asAppUser((client) => client.query(statement));
    for (const table of ['onboarding_events', 'onboarding_pages', 'ai_usage']) {
      expect(await failureOf(attempt(`update ${table} set studio_id = studio_id`)), table).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
      expect(await failureOf(attempt(`delete from ${table}`)), table).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it('keeps a page once, however often a retried step hands it in', async () => {
    const run = await newRun();
    const page = {
      studioId: A.id,
      runId: run.id,
      url: 'https://old-site.example/preise',
      title: 'Preise',
      text: 'Familienshooting 290 Euro',
    };
    const first = await db.withStudio(A.id, (tx) => queries.onboarding.insertReadPages(tx, [page]));
    const second = await db.withStudio(A.id, (tx) =>
      queries.onboarding.insertReadPages(tx, [page, { ...page, url: `${page.url}/extra` }]),
    );
    expect([first, second]).toEqual([1, 1]);
    const read = await db.withStudio(A.id, (tx) => queries.onboarding.listReadPages(tx, run.id));
    expect(read.map((row) => row.url)).toEqual([page.url, `${page.url}/extra`]);
    // The other studio's reader sees none of it.
    expect(await db.withStudio(B.id, (tx) => queries.onboarding.listReadPages(tx, run.id))).toEqual(
      [],
    );
  });
});

describe('what a model call cost', () => {
  it('adds up per payer, and one studio’s spending is not another’s', async () => {
    const spent = (studioId: string, payer: 'platform' | 'studio') =>
      db.withStudio(studioId, (tx) => queries.ai.spentBy(tx, payer));
    const before = { a: await spent(A.id, 'platform'), b: await spent(B.id, 'platform') };
    const call = (costMicroUsd: number, payer: 'platform' | 'studio') =>
      db.withStudio(A.id, (tx) =>
        queries.ai.insertAiUsage(tx, {
          studioId: A.id,
          purpose: 'onboarding.extract-services',
          payer,
          model: 'claude-opus-5-5',
          inputTokens: 30_000,
          outputTokens: 2_000,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costMicroUsd,
          latencyMs: 4200,
          outcome: 'ok',
        }),
      );
    await call(160_000, 'platform');
    await call(40_000, 'platform');
    await call(999_000, 'studio');
    expect(await spent(A.id, 'platform')).toBe(before.a + 200_000);
    expect(await spent(B.id, 'platform')).toBe(before.b);
  });

  it('is refused with a payer or an outcome the ledger does not know, or a negative count', async () => {
    const insert = (change: string) => () =>
      db.withStudio(A.id, (tx) =>
        tx.execute(
          sql.raw(
            `insert into ai_usage (studio_id, purpose, payer, model, input_tokens, output_tokens, cost_micro_usd, latency_ms, outcome)
             select '${A.id}', ${change}`,
          ),
        ),
      );
    expect(await failureOf(insert(`'a.purpose', 'nobody', 'fake', 1, 1, 0, 1, 'ok'`))).toBe(
      CHECK_VIOLATION,
    );
    expect(await failureOf(insert(`'a.purpose', 'platform', 'fake', 1, 1, 0, 1, 'fine'`))).toBe(
      CHECK_VIOLATION,
    );
    expect(await failureOf(insert(`'a.purpose', 'platform', 'fake', 1, 1, -5, 1, 'ok'`))).toBe(
      CHECK_VIOLATION,
    );
    expect(await failureOf(insert(`'Not A Name', 'platform', 'fake', 1, 1, 0, 1, 'ok'`))).toBe(
      CHECK_VIOLATION,
    );
  });
});

describe('what a studio offers', () => {
  const service = (name: string, price: queries.offer.ServicePrice | null = null) =>
    db.withStudio(A.id, (tx) =>
      queries.offer.insertService(tx, {
        studioId: A.id,
        name,
        description: null,
        price,
        createdByType: 'user',
        createdById: demoPeople.ownerA.id,
        now: NOW,
      }),
    );

  it('is listed in the order it was added, with a price only where one was stated', async () => {
    const family = await service('Familie', { kind: 'fixed', amountMinor: 29000, currency: 'EUR' });
    const business = await service('Business');
    expect(business.position).toBe(family.position + 1);
    expect(family).toMatchObject({ priceKind: 'fixed', amountMinor: 29000, currency: 'EUR' });
    expect(business).toMatchObject({ priceKind: null, amountMinor: null, currency: null });
    const listed = await db.withStudio(A.id, (tx) => queries.offer.listServices(tx));
    const names = listed.map((row) => row.name);
    expect(names.indexOf('Familie')).toBeLessThan(names.indexOf('Business'));
  });

  it('cannot have half a price, or a price of nothing', async () => {
    const row = await service('Halbe Sache');
    const set = (assignment: string) => () =>
      db.withStudio(A.id, (tx) =>
        tx.execute(sql.raw(`update services set ${assignment} where id = '${row.id}'`)),
      );
    expect(await failureOf(set(`amount_minor = 29000`))).toBe(CHECK_VIOLATION);
    expect(await failureOf(set(`price_kind = 'fixed', currency = 'EUR'`))).toBe(CHECK_VIOLATION);
    expect(await failureOf(set(`price_kind = 'fixed', amount_minor = 0, currency = 'EUR'`))).toBe(
      CHECK_VIOLATION,
    );
    expect(await failureOf(set(`price_kind = 'about', amount_minor = 100, currency = 'EUR'`))).toBe(
      CHECK_VIOLATION,
    );
    expect(await failureOf(set(`price_kind = 'from', amount_minor = 100, currency = 'euro'`))).toBe(
      CHECK_VIOLATION,
    );
  });

  it('can be changed, removed and put back, and is never deleted', async () => {
    const row = await service('Paarshooting');
    await db.withStudio(A.id, async (tx) => {
      const changed = await queries.offer.updateService(
        tx,
        row.id,
        {
          name: 'Paare',
          description: 'Zu zweit.',
          price: { kind: 'from', amountMinor: 19000, currency: 'EUR' },
        },
        later(5),
      );
      expect(changed).toMatchObject({ name: 'Paare', priceKind: 'from', updatedAt: later(5) });

      await queries.offer.removeService(tx, row.id, later(10));
      expect((await queries.offer.listServices(tx)).map((s) => s.id)).not.toContain(row.id);
      expect((await queries.offer.listRemovedServices(tx, 50)).map((s) => s.id)).toContain(row.id);
      // What was removed cannot be edited behind the studio's back.
      expect(
        await queries.offer.updateService(
          tx,
          row.id,
          { name: 'x', description: null, price: null },
          NOW,
        ),
      ).toBeUndefined();
      expect(await queries.offer.restoreService(tx, row.id, later(20))).toMatchObject({
        deletedAt: null,
      });
    });
    expect(await failureOf(() => asAppUser((client) => client.query(`delete from services`)))).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it('names a lead source once, whatever its capitals, and each studio has its own', async () => {
    const add = (studioId: string, name: string) =>
      db.withStudio(studioId, (tx) =>
        queries.offer.insertLeadSource(tx, { studioId, name, now: NOW }),
      );
    expect(await add(A.id, 'Instagram')).toBeDefined();
    expect(await add(A.id, 'instagram')).toBeUndefined();
    expect(await add(B.id, 'Instagram')).toBeDefined();
    const names = (await db.withStudio(A.id, (tx) => queries.offer.listLeadSources(tx))).map(
      (row) => row.name,
    );
    expect(names.filter((name) => name.toLowerCase() === 'instagram')).toEqual(['Instagram']);
  });
});

describe('the preview link of a site', () => {
  const HASH = 'ab'.repeat(32);
  const look = { layout: 'classic', palette: 'atelier' };

  it('is kept as a hash with an end, and can be cleared', async () => {
    const saved = await db.withStudio(B.id, (tx) =>
      queries.site.savePreview(tx, {
        studioId: B.id,
        preview: { tokenHash: HASH, expiresAt: later(3600) },
        look,
        now: NOW,
      }),
    );
    expect(saved).toMatchObject({ previewTokenHash: HASH, previewExpiresAt: later(3600) });
    // The look the studio already had is not touched by it.
    const settings = await db.withStudio(B.id, (tx) => queries.site.findSiteSettings(tx));
    expect(settings?.palette).not.toBe('');

    const cleared = await db.withStudio(B.id, (tx) =>
      queries.site.savePreview(tx, { studioId: B.id, preview: null, look, now: later(5) }),
    );
    expect(cleared).toMatchObject({ previewTokenHash: null, previewExpiresAt: null });
  });

  it('cannot be a link without an end, or anything but a hash', async () => {
    const set = (assignment: string) => () =>
      db.withStudio(B.id, (tx) => tx.execute(sql.raw(`update site_settings set ${assignment}`)));
    expect(await failureOf(set(`preview_token_hash = '${HASH}'`))).toBe(CHECK_VIOLATION);
    expect(
      await failureOf(set(`preview_token_hash = 'the-secret', preview_expires_at = now()`)),
    ).toBe(CHECK_VIOLATION);
  });

  it('shows the newest version of a page, where the public read shows only the live one', async () => {
    const path = '/preview-test';
    await db.withStudio(B.id, async (tx) => {
      const page = await queries.site.insertPage(tx, {
        studioId: B.id,
        groupId: '0193b000-0000-7000-8000-0000000000f2',
        locale: 'en',
        path,
        navOrder: null,
      });
      const version = (number: number, title: string) =>
        queries.site.insertPageVersion(tx, {
          studioId: B.id,
          pageId: page.id,
          version: number,
          schemaVersion: 1,
          title,
          seoTitle: null,
          seoDescription: null,
          blocks: [],
          createdByType: 'user',
          createdById: demoPeople.ownerB.id,
        });
      await version(1, 'First');
      expect(await queries.site.findPublishedPage(tx, path)).toBeUndefined();
      expect((await queries.site.findLatestPage(tx, path))?.version.title).toBe('First');

      const first = await queries.site.findLatestPage(tx, path);
      await queries.site.setPublishedVersion(tx, page.id, first?.version.id ?? null, NOW);
      await version(2, 'Second');
      expect((await queries.site.findPublishedPage(tx, path))?.version.title).toBe('First');
      expect((await queries.site.findLatestPage(tx, path))?.version.title).toBe('Second');
      const line = (await queries.site.listLatestPages(tx)).find((entry) => entry.path === path);
      expect(line?.title).toBe('Second');
    });
    expect(
      await db.withStudio(A.id, (tx) => queries.site.findLatestPage(tx, path)),
    ).toBeUndefined();
  });
});
