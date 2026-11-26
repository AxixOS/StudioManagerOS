/**
 * Erasing a photograph for good (ADR 0035), through the commands and against
 * Postgres:
 *   - a removed photograph can be put back for a week, and no longer
 *   - erasing one at once is a person's decision, approved like publishing
 *   - the daily job cannot choose what is erased: this layer decides what is due
 *   - a photograph's row goes only after its files, and only if it was marked
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { decide } from '../src/kernel/index.ts';
import {
  ERASE_AGAIN_AFTER_HOURS,
  GIVE_UP_UPLOAD_HOURS,
  KEEP_REMOVED_DAYS,
} from '../src/media/domain/index.ts';
import { codeOf, sql } from './helpers.ts';
import { begin, jobs, readyPhoto, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

let site: SiteHarness;
let other: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('erase-one');
  other = await createSiteHarness('erase-two');
});

afterAll(async () => {
  await site.close();
  await other.close();
});

/** A photograph that is in the library, then removed at `at`. */
async function removedPhoto(studio: SiteHarness, at: Date) {
  const asset = await readyPhoto(studio);
  return run(studio.kernelAt(at).run(commands.asset.remove, { assetId: asset.id }, studio.owner));
}

const eraseDue = (assetId: string) =>
  sql<{ payload: Record<string, string> }>(
    `select payload from outbox where event_name = 'asset/erase-due' and payload->>'assetId' = $1`,
    [assetId],
  );

const rowOf = async (assetId: string) =>
  (
    await sql<{ deleted_at: Date | null; erasing_since: Date | null }>(
      `select deleted_at, erasing_since from assets where id = $1`,
      [assetId],
    )
  )[0];

describe('a removed photograph', () => {
  it('says until when it can be put back: a week after it was removed', async () => {
    const at = new Date('2026-11-15T10:00:00Z');
    const removed = await removedPhoto(site, at);
    expect(KEEP_REMOVED_DAYS).toBe(7);
    expect(removed).toMatchObject({
      removedAt: '2026-11-15T10:00:00.000Z',
      erasedAfter: '2026-11-22T10:00:00.000Z',
    });

    const { removed: list } = await run(site.kernel.run(commands.asset.list, {}, site.owner));
    expect(list.find((asset) => asset.id === removed.id)?.erasedAfter).toBe(
      '2026-11-22T10:00:00.000Z',
    );
    const inLibrary = await readyPhoto(site);
    expect(inLibrary.erasedAfter).toBeNull();
  });
});

describe('erasing a photograph at once', () => {
  it('only asks: nothing is erased until a person approves, and then it cannot come back', async () => {
    const removed = await removedPhoto(site, new Date('2026-11-15T10:00:00Z'));
    const asked = await site.kernel.run(commands.asset.erase, { assetId: removed.id }, site.owner);
    if (asked.status !== 'proposed') throw new Error('Erasing must be a proposal.');
    // The confirmation says which file, when it was removed, and what happens if nothing is done.
    expect(asked.proposal.preview.facts).toEqual([
      { key: 'file', value: 'north-window.jpg' },
      { key: 'removed', value: '2026-11-15T10:00:00.000Z' },
      { key: 'otherwise', value: '2026-11-22T10:00:00.000Z' },
    ]);
    expect(await eraseDue(removed.id)).toEqual([]);
    expect((await rowOf(removed.id))?.erasing_since).toBeNull();

    await site.kernel.approve(asked.proposal.id, site.owner);
    expect((await eraseDue(removed.id)).map((event) => event.payload)).toEqual([
      { studioId: site.studioId, assetId: removed.id },
    ]);
    expect((await rowOf(removed.id))?.erasing_since).toBeInstanceOf(Date);

    // The point of no return: not in the list of removed photographs, and no way back.
    const { removed: list } = await run(site.kernel.run(commands.asset.list, {}, site.owner));
    expect(list.map((asset) => asset.id)).not.toContain(removed.id);
    expect(
      await codeOf(site.kernel.run(commands.asset.restore, { assetId: removed.id }, site.owner)),
    ).toBe('not_found:asset');
    expect(
      await codeOf(site.kernel.run(commands.asset.erase, { assetId: removed.id }, site.owner)),
    ).toBe('not_found:asset');
  });

  it('is refused for a photograph that is in the library: it has to be removed first', async () => {
    const asset = await readyPhoto(site);
    const attempt = site.kernel.run(commands.asset.erase, { assetId: asset.id }, site.owner);
    await expect(attempt).rejects.toMatchObject({ code: 'conflict', reason: 'not_removed' });
  });

  it('erases nothing if the photograph was put back before the approval', async () => {
    const removed = await removedPhoto(site, new Date('2026-11-15T10:00:00Z'));
    const asked = await site.kernel.run(commands.asset.erase, { assetId: removed.id }, site.owner);
    if (asked.status !== 'proposed') throw new Error('Erasing must be a proposal.');
    await run(site.kernel.run(commands.asset.restore, { assetId: removed.id }, site.owner));

    await expect(site.kernel.approve(asked.proposal.id, site.owner)).rejects.toMatchObject({
      code: 'conflict',
      reason: 'not_removed',
    });
    expect(await rowOf(removed.id)).toMatchObject({ deleted_at: null, erasing_since: null });
    expect(await eraseDue(removed.id)).toEqual([]);
  });

  it('is for the people who work on the site, and never for a job or another studio', async () => {
    const removed = await removedPhoto(site, new Date('2026-11-15T10:00:00Z'));
    const input = { assetId: removed.id };
    const staff = await site.kernel.run(commands.asset.erase, input, site.staff);
    expect(staff.status).toBe('proposed');
    expect(await codeOf(site.kernel.run(commands.asset.erase, input, site.assistant))).toBe(
      'forbidden',
    );
    // The job that erases files cannot decide to erase one.
    expect(decide(commands.asset.erase, jobs(site))).toBe('denied');
    expect(await codeOf(other.kernel.run(commands.asset.erase, input, other.owner))).toBe(
      'not_found:asset',
    );
  });
});

describe('when the week is over', () => {
  it('the daily job starts the erasing, and not a second earlier', async () => {
    const at = new Date('2026-11-15T10:00:00Z');
    const removed = await removedPhoto(site, at);
    const expireAt = (now: Date) =>
      run(site.kernelAt(now).run(commands.asset.expire, {}, jobs(site)));

    const early = await expireAt(new Date(at.getTime() + KEEP_REMOVED_DAYS * DAY - 1000));
    expect(await eraseDue(removed.id)).toEqual([]);
    expect(early.more).toBe(false);
    // Still there to be put back.
    expect((await rowOf(removed.id))?.erasing_since).toBeNull();

    const onTime = await expireAt(new Date(at.getTime() + KEEP_REMOVED_DAYS * DAY));
    expect(onTime.marked).toBeGreaterThanOrEqual(1);
    expect((await eraseDue(removed.id)).map((event) => event.payload)).toEqual([
      { studioId: site.studioId, assetId: removed.id },
    ]);
    expect(
      await codeOf(site.kernel.run(commands.asset.restore, { assetId: removed.id }, site.owner)),
    ).toBe('not_found:asset');

    // Asked again an hour later, it does not start the same erasing twice.
    await expireAt(new Date(at.getTime() + KEEP_REMOVED_DAYS * DAY + HOUR));
    expect(await eraseDue(removed.id)).toHaveLength(1);
  });

  it('tells the job again about a photograph that is still there a day after its erasing began', async () => {
    const at = new Date('2026-11-15T10:00:00Z');
    const removed = await removedPhoto(site, at);
    const asked = await site
      .kernelAt(at)
      .run(commands.asset.erase, { assetId: removed.id }, site.owner);
    if (asked.status !== 'proposed') throw new Error('Erasing must be a proposal.');
    await site.kernelAt(at).approve(asked.proposal.id, site.owner);
    expect(await eraseDue(removed.id)).toHaveLength(1);
    const expireAfter = (ms: number) =>
      run(site.kernelAt(new Date(at.getTime() + ms)).run(commands.asset.expire, {}, jobs(site)));

    // An hour later the job may still be at it.
    await expireAfter(HOUR);
    expect(await eraseDue(removed.id)).toHaveLength(1);
    // A day later the photograph should be long gone. It is not, so the job is told again.
    const told = await expireAfter(ERASE_AGAIN_AFTER_HOURS * HOUR);
    expect(told.again).toBeGreaterThanOrEqual(1);
    expect(await eraseDue(removed.id)).toHaveLength(2);
  });

  it('a photograph that was put back in time stays', async () => {
    const at = new Date('2026-11-15T10:00:00Z');
    const removed = await removedPhoto(site, at);
    await run(site.kernel.run(commands.asset.restore, { assetId: removed.id }, site.owner));
    await run(
      site.kernelAt(new Date(at.getTime() + 30 * DAY)).run(commands.asset.expire, {}, jobs(site)),
    );
    expect(await rowOf(removed.id)).toMatchObject({ deleted_at: null, erasing_since: null });
  });

  it('an upload that never arrived is given up after a day, and not after an hour', async () => {
    // An upload's age is counted from the database's own clock.
    const { assetId } = await begin(site);
    const expireIn = (ms: number) =>
      run(site.kernelAt(new Date(Date.now() + ms)).run(commands.asset.expire, {}, jobs(site)));

    await expireIn(HOUR);
    expect((await rowOf(assetId))?.erasing_since).toBeNull();

    await expireIn(GIVE_UP_UPLOAD_HOURS * HOUR + 60_000);
    const row = await rowOf(assetId);
    expect(row?.erasing_since).toBeInstanceOf(Date);
    // It was never in the library, so it counts as removed from the moment it was given up.
    expect(row?.deleted_at).toEqual(row?.erasing_since);
    expect(await eraseDue(assetId)).toHaveLength(1);
  });

  it('only the job may ask, and only for its own studio', async () => {
    expect(await codeOf(site.kernel.run(commands.asset.expire, {}, site.owner))).toBe('forbidden');
    const removed = await removedPhoto(site, new Date('2026-11-15T10:00:00Z'));
    // The other studio's job, a month later: this studio's photograph is none of its business.
    await run(
      other.kernelAt(new Date('2026-12-15T10:00:00Z')).run(commands.asset.expire, {}, jobs(other)),
    );
    expect((await rowOf(removed.id))?.erasing_since).toBeNull();
  });
});

describe('what the erasing job is told, and what it records', () => {
  it('names the original and every size, and nothing for a photograph that is staying', async () => {
    const removed = await removedPhoto(site, new Date('2026-11-15T10:00:00Z'));
    const load = () =>
      run(site.kernel.run(commands.asset.erasingJob, { assetId: removed.id }, jobs(site)));

    // Removed, but still there to be put back: the job gets nothing to erase.
    expect((await load()).files).toBeNull();

    const asked = await site.kernel.run(commands.asset.erase, { assetId: removed.id }, site.owner);
    if (asked.status !== 'proposed') throw new Error('Erasing must be a proposal.');
    await site.kernel.approve(asked.proposal.id, site.owner);

    expect((await load()).files).toEqual({
      originalKey: `studios/${site.studioId}/assets/${removed.id}/original`,
      derivatives: [
        `${removed.ref}/1/960.avif`,
        `${removed.ref}/1/960.webp`,
        `${removed.ref}/1/2400.webp`,
      ],
      // A website photograph has no private sizes; a gallery's has (ADR 0054).
      privateSizes: [],
      multipartUploadId: null,
    });
    // A person cannot read this, and the other studio's job finds nothing.
    expect(
      await codeOf(site.kernel.run(commands.asset.erasingJob, { assetId: removed.id }, site.owner)),
    ).toBe('forbidden');
    const elsewhere = await run(
      other.kernel.run(commands.asset.erasingJob, { assetId: removed.id }, jobs(other)),
    );
    expect(elsewhere.files).toBeNull();
  });

  it('forgets the photograph once its files are gone, and only a photograph on its way out', async () => {
    const staying = await removedPhoto(site, new Date('2026-11-15T10:00:00Z'));
    const record = (assetId: string) =>
      site.kernel.run(commands.asset.recordErased, { assetId }, jobs(site));
    // Removed is not erased: the row cannot go yet.
    expect(await codeOf(record(staying.id))).toBe('not_found:asset');
    expect(await rowOf(staying.id)).toBeDefined();

    const leaving = await removedPhoto(site, new Date('2026-11-01T10:00:00Z'));
    await run(
      site.kernelAt(new Date('2026-11-08T10:00:00Z')).run(commands.asset.expire, {}, jobs(site)),
    );
    await run(record(leaving.id));
    expect(await rowOf(leaving.id)).toBeUndefined();
    // A second delivery of the same job finds nothing left to do.
    const again = await run(
      site.kernel.run(commands.asset.erasingJob, { assetId: leaving.id }, jobs(site)),
    );
    expect(again.files).toBeNull();
    expect(await codeOf(record(leaving.id))).toBe('not_found:asset');
    expect(
      await codeOf(
        site.kernel.run(commands.asset.recordErased, { assetId: leaving.id }, site.owner),
      ),
    ).toBe('forbidden');
  });

  it('writes down who decided and what was done', async () => {
    const removed = await removedPhoto(site, new Date('2026-11-15T10:00:00Z'));
    const asked = await site.kernel.run(commands.asset.erase, { assetId: removed.id }, site.owner);
    if (asked.status !== 'proposed') throw new Error('Erasing must be a proposal.');
    await site.kernel.approve(asked.proposal.id, site.owner);
    await run(site.kernel.run(commands.asset.recordErased, { assetId: removed.id }, jobs(site)));

    const entries = await sql<{
      action: string;
      actor_type: string;
      actor_id: string;
      outcome: string;
    }>(
      `select action, actor_type, actor_id, outcome from audit_log
        where entity_id = $1 and action in ('asset.erase', 'asset.record-erased') order by created_at`,
      [removed.id],
    );
    expect(entries).toEqual([
      { action: 'asset.erase', actor_type: 'user', actor_id: site.owner.userId, outcome: 'ok' },
      { action: 'asset.record-erased', actor_type: 'system', actor_id: 'jobs', outcome: 'ok' },
    ]);
  });
});
