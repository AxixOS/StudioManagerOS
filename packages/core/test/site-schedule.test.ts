/**
 * Publishing at a later moment, through the commands and against Postgres
 * (ADR 0042):
 *   - scheduling is a proposal a person approves; approving it publishes nothing yet
 *   - when the moment comes, the jobs app publishes exactly what was approved
 *   - a cancelled or replaced schedule publishes nothing; only the jobs app can carry one out
 */
import { queries } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { asSystem, sampleBlocks } from '../src/testing/index.ts';
import { codeOf } from './helpers.ts';
import { createPage, createSiteHarness, isLive, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('site-schedule');
});

afterAll(async () => {
  await site.close();
});

// The studio's clock is Vienna's. These tests stand on 17 November 2026, at noon in Vienna.
const NOW = new Date('2026-11-17T11:00:00Z');
const at = (instant: string) => site.kernelAt(new Date(instant));
const jobs = () => asSystem('jobs', site.studioId);

async function schedule(pageId: string, local: string, version = 1) {
  const proposed = await at(NOW.toISOString()).run(
    commands.page.schedulePublish,
    { pageId, version, at: local },
    site.owner,
  );
  if (proposed.status !== 'proposed') throw new Error('Scheduling must be proposed.');
  return proposed.proposal;
}

async function approve(proposalId: string, instant = NOW.toISOString()) {
  return at(instant).approve(proposalId, site.owner);
}

async function carryOut(scheduleId: string, instant: string) {
  const result = await at(instant).run(commands.page.publishScheduled, { scheduleId }, jobs());
  if (result.status !== 'done') throw new Error('Carrying out must not need approval.');
  return result.output;
}

const lineOf = async (pageId: string) => {
  const result = await site.kernel.run(commands.page.list, {}, site.owner);
  if (result.status !== 'done') throw new Error('page.list did not run.');
  return result.output.pages.find((line) => line.id === pageId);
};

const scheduleIdOf = async (pageId: string): Promise<string> => {
  const found = await site.db.withStudio(site.studioId, (tx) =>
    queries.pageSchedules.findScheduleOfPage(tx, pageId),
  );
  if (found === undefined) throw new Error(`No schedule for ${pageId}.`);
  return found.id;
};

describe('publishing at a later moment', () => {
  it('is proposed with the moment on the studio’s clock, and approving it publishes nothing yet', async () => {
    const pageId = await createPage(site, { path: '/herbst', title: 'Herbst' });
    const proposal = await schedule(pageId, '2026-11-20T09:00');
    expect(proposal.preview.facts).toEqual(
      expect.arrayContaining([
        { key: 'page', value: 'Herbst' },
        { key: 'version', value: '1' },
        { key: 'when', value: '2026-11-20T09:00' },
        { key: 'timeZone', value: 'Europe/Vienna' },
        { key: 'at', value: '2026-11-20T08:00:00.000Z' },
      ]),
    );
    await approve(proposal.id);
    expect(await isLive(site, '/herbst')).toBe(false);
    expect((await lineOf(pageId))?.scheduled).toEqual({
      version: 1,
      at: '2026-11-20T08:00:00.000Z',
    });
  });

  it('goes live when its moment comes, and not a moment before', async () => {
    const pageId = await createPage(site, { path: '/winter', title: 'Winter' });
    await approve((await schedule(pageId, '2026-11-18T07:30')).id);
    const scheduleId = await scheduleIdOf(pageId);

    expect(await carryOut(scheduleId, '2026-11-18T06:29:00Z')).toEqual({
      outcome: 'early',
      publishAt: '2026-11-18T06:30:00.000Z',
    });
    expect(await isLive(site, '/winter')).toBe(false);

    expect(await carryOut(scheduleId, '2026-11-18T06:30:05Z')).toEqual({
      outcome: 'published',
      publishAt: null,
    });
    expect(await isLive(site, '/winter')).toBe(true);
    expect((await lineOf(pageId))?.scheduled).toBeNull();
    // A second delivery of the same moment finds nothing left to do.
    expect((await carryOut(scheduleId, '2026-11-18T06:31:00Z')).outcome).toBe('gone');
  });

  it('publishes nothing once it is called off, and calling off needs no approval', async () => {
    const pageId = await createPage(site, { path: '/abgesagt', title: 'Abgesagt' });
    await approve((await schedule(pageId, '2026-11-19T10:00')).id);
    const scheduleId = await scheduleIdOf(pageId);
    const cancelled = await site.kernel.run(commands.page.cancelSchedule, { pageId }, site.owner);
    expect(cancelled.status).toBe('done');
    expect((await carryOut(scheduleId, '2026-11-19T10:00:00Z')).outcome).toBe('gone');
    expect(await isLive(site, '/abgesagt')).toBe(false);
  });

  it('refuses a moment that has passed, one more than a year ahead, and a second schedule', async () => {
    const pageId = await createPage(site, { path: '/regeln', title: 'Regeln' });
    const ask = (local: string) =>
      codeOf(
        at(NOW.toISOString()).run(
          commands.page.schedulePublish,
          { pageId, version: 1, at: local },
          site.owner,
        ),
      );
    expect(await ask('2026-11-17T11:59')).toBe('invalid_input:at');
    expect(await ask('2027-12-01T09:00')).toBe('invalid_input:at');
    expect(await ask('morgen früh')).toBe('invalid_input');

    await approve((await schedule(pageId, '2026-11-21T09:00')).id);
    expect(await ask('2026-11-22T09:00')).toBe('conflict:already_scheduled');
  });

  it('is refused at the approval if its moment passed while it waited for one', async () => {
    const pageId = await createPage(site, { path: '/zu-spaet', title: 'Zu spät' });
    const proposal = await schedule(pageId, '2026-11-17T12:30');
    expect(await codeOf(approve(proposal.id, '2026-11-17T12:00:00Z'))).toBe('invalid_input:at');
    expect((await lineOf(pageId))?.scheduled).toBeNull();
  });

  it('is carried out by the jobs app only; a person cannot publish through it', async () => {
    const pageId = await createPage(site, { path: '/nur-jobs', title: 'Nur Jobs' });
    await approve((await schedule(pageId, '2026-11-18T09:00')).id);
    const scheduleId = await scheduleIdOf(pageId);
    expect(
      await codeOf(
        at('2026-11-18T09:00:00Z').run(commands.page.publishScheduled, { scheduleId }, site.owner),
      ),
    ).toBe('forbidden');
  });

  it('a fix published today leaves what was planned for later in place', async () => {
    const pageId = await createPage(site, {
      path: '/geplant',
      title: 'Geplant',
      document: { blocks: [sampleBlocks.faq] },
    });
    await site.kernel.run(
      commands.page.saveDraft,
      {
        pageId,
        baseVersion: 1,
        document: {
          title: 'Geplant, neu',
          seoTitle: null,
          seoDescription: null,
          blocks: [sampleBlocks.faq],
        },
      },
      site.owner,
    );
    await approve((await schedule(pageId, '2026-11-20T09:00', 2)).id);
    // Version 1 goes live now; version 2 is still planned for Friday.
    const now = await site.kernel.run(commands.page.publish, { pageId, version: 1 }, site.owner);
    if (now.status !== 'proposed') throw new Error('Publishing must be proposed.');
    await site.kernel.approve(now.proposal.id, site.owner);
    expect((await lineOf(pageId))?.scheduled).toMatchObject({ version: 2 });
  });
});
