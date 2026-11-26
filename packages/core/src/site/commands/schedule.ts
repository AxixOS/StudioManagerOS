/**
 * Publishing a page at a later moment (ADR 0042).
 *
 * Scheduling is itself the proposal: a person approves exactly this page,
 * this version and this moment. When the moment comes, the jobs app carries
 * out what was approved and nothing else. It cannot choose a page, a version
 * or a time; it can only publish a schedule that a person approved and that
 * still stands. Cancelling makes nothing public, so it needs no approval.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { localTimeOf, LOCAL_TIME, scheduledMoment } from '../domain/schedule.ts';
import { pageLineDto } from './dto.ts';
import { pageLine } from './pages.ts';
import { address, goLive, publishable } from './publish.ts';

async function timeZoneOf(tx: StudioTx, studioId: string): Promise<string> {
  const studio = await queries.studios.currentStudio(tx, studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  return studio.timeZone;
}

const scheduleInput = z.strictObject({
  pageId: z.uuid(),
  version: z.int().min(1),
  /** A day and a time on the studio's own clock: `2026-11-20T09:00`. */
  at: z.string().regex(LOCAL_TIME, 'not_a_time'),
});

/** Everything that must hold, at the preview and again at the approval. */
async function schedulable(
  tx: StudioTx,
  studioId: string,
  input: z.infer<typeof scheduleInput>,
  now: Date,
) {
  const target = await publishable(tx, input.pageId, input.version);
  if ((await queries.pageSchedules.findScheduleOfPage(tx, input.pageId)) !== undefined) {
    throw new CommandError('conflict', 'already_scheduled');
  }
  const timeZone = await timeZoneOf(tx, studioId);
  const moment = scheduledMoment(input.at, timeZone, now);
  if (!moment.ok) {
    throw new CommandError('invalid_input', 'at', [{ path: 'at', code: moment.problem }]);
  }
  return { ...target, at: moment.at, timeZone };
}

export const pageSchedulePublish = defineCommand({
  name: 'page.schedule-publish',
  summary: 'Publish one version of a page at a later moment, on the studio’s own clock.',
  input: scheduleInput,
  output: pageLineDto,
  permission: 'site:publish',
  effect: 'publish',
  async preview(ctx, input) {
    const { page, version, liveVersion, at, timeZone } = await schedulable(
      ctx.tx,
      ctx.studioId,
      input,
      ctx.now,
    );
    return {
      facts: [
        { key: 'page', value: version.title },
        { key: 'address', value: await address(ctx.tx, page.path) },
        { key: 'version', value: String(version.version) },
        { key: 'replaces', value: liveVersion === undefined ? '' : String(liveVersion) },
        // On the studio's clock, as the person typed it, and the exact moment.
        { key: 'when', value: localTimeOf(at, timeZone) },
        { key: 'timeZone', value: timeZone },
        { key: 'at', value: at.toISOString() },
      ],
    };
  },
  async handler(ctx, input) {
    // Checked again: the moment may have passed between the preview and the approval.
    const { page, version, at } = await schedulable(ctx.tx, ctx.studioId, input, ctx.now);
    const schedule = await queries.pageSchedules.insertPageSchedule(ctx.tx, {
      studioId: ctx.studioId,
      pageId: page.id,
      versionId: version.id,
      publishAt: at,
      createdByType: ctx.actor.kind,
      createdById: actorId(ctx.actor),
    });
    await ctx.emit('page/publish.scheduled', {
      studioId: ctx.studioId,
      scheduleId: schedule.id,
      publishAt: at.toISOString(),
    });
    ctx.entity('page', page.id);
    return pageLine(ctx.tx, page.id);
  },
});

export const pageCancelSchedule = defineCommand({
  name: 'page.cancel-schedule',
  summary: 'Call off a publication that was planned for later. Nothing goes live.',
  input: z.strictObject({ pageId: z.uuid() }),
  output: pageLineDto,
  permission: 'site:publish',
  effect: 'write',
  async handler(ctx, input) {
    const schedule = await queries.pageSchedules.findScheduleOfPage(ctx.tx, input.pageId);
    if (schedule === undefined) throw new CommandError('not_found', 'schedule');
    await queries.pageSchedules.deletePageSchedule(ctx.tx, schedule.id);
    ctx.entity('page', input.pageId);
    return pageLine(ctx.tx, input.pageId);
  },
});

/**
 * The job's one step. A `write`, not a `publish`: the decision was the
 * approval of the schedule, and a second proposal at the moment itself would
 * have nobody there to approve it. What it publishes is what was approved, or
 * nothing.
 */
export const pagePublishScheduled = defineCommand({
  name: 'page.publish-scheduled',
  summary: 'Carry out a publication a person approved for this moment, if it still stands.',
  input: z.strictObject({ scheduleId: z.uuid() }),
  output: z.strictObject({
    /** published: it went live · gone: cancelled or replaced · early: its moment is still to come · already-live: nothing to do */
    outcome: z.enum(['published', 'gone', 'early', 'already-live']),
    /** When it is due, for an early run. */
    publishAt: z.iso.datetime().nullable(),
  }),
  permission: 'site:publish-scheduled',
  effect: 'write',
  async handler(ctx, input) {
    const schedule = await queries.pageSchedules.findPageSchedule(ctx.tx, input.scheduleId);
    if (schedule === undefined) return { outcome: 'gone' as const, publishAt: null };
    if (schedule.publishAt.getTime() > ctx.now.getTime()) {
      return { outcome: 'early' as const, publishAt: schedule.publishAt.toISOString() };
    }
    const version = await queries.site.findPageVersionById(ctx.tx, schedule.versionId);
    if (version === undefined) throw new CommandError('not_found', 'version');
    ctx.entity('page', schedule.pageId);
    const page = await queries.site.findPage(ctx.tx, schedule.pageId);
    if (page?.publishedVersionId === version.id) {
      await queries.pageSchedules.deletePageSchedule(ctx.tx, schedule.id);
      return { outcome: 'already-live' as const, publishAt: null };
    }
    // The same checks as a publication now. If one fails (a photograph left the library),
    // nothing is published and the schedule stays, past its moment, for a person to see.
    const target = await publishable(ctx.tx, schedule.pageId, version.version);
    await goLive(ctx.tx, target.page, target.version, ctx.now);
    await queries.pageSchedules.deletePageSchedule(ctx.tx, schedule.id);
    return { outcome: 'published' as const, publishAt: null };
  },
});

/** The sweep's question inside one studio: which schedules are due and were not carried out. */
export const pageDueSchedules = defineCommand({
  name: 'page.due-schedules',
  summary: 'List the scheduled publications whose moment has come, for the jobs app to carry out.',
  input: z.strictObject({}),
  output: z.strictObject({ scheduleIds: z.array(z.uuid()) }),
  permission: 'site:publish-scheduled',
  effect: 'read',
  async handler(ctx) {
    const due = await queries.pageSchedules.listDueSchedules(ctx.tx, ctx.now);
    return { scheduleIds: due.map((schedule) => schedule.id) };
  },
});
