/**
 * Starting a run, and watching it (ADR 0036).
 *
 * A studio gives the address of its current website. Nothing is fetched and no
 * model is called here: the command checks that another attempt is allowed,
 * records it, and leaves an event for the job. What the job finds arrives in
 * the progress feed, one counted fact per line.
 */
import { ONBOARDING_STATUSES, queries } from '@studio/db';
import { z } from 'zod';
import { budgetAfter } from '../../ai/domain/budget.ts';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { ATTEMPTS } from '../domain/facts.ts';
import { progressSchema, REFUSALS, runSummarySchema } from '../domain/progress.ts';
import { sourceUrlSchema } from '../domain/source.ts';

const ENDED = ['ready', 'refused', 'failed'];

export const runDto = z.strictObject({
  id: z.uuid(),
  sourceUrl: z.string(),
  status: z.enum(ONBOARDING_STATUSES),
  /** Why nothing could be built. Only with `refused`. */
  refusal: z.enum(REFUSALS).nullable(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  /** What it made. Only with `ready`. */
  summary: runSummarySchema.nullable(),
  /** The progress feed so far, oldest first. */
  feed: z.array(z.strictObject({ seq: z.int(), at: z.iso.datetime(), line: progressSchema })),
});
export type RunDto = z.infer<typeof runDto>;

const attemptsDto = z.strictObject({
  used: z.int(),
  max: z.int(),
  /** From when the next attempt may start, or `null` if now. */
  nextAt: z.iso.datetime().nullable(),
  /** Whether the platform's budget for this studio has anything left. */
  budgetLeft: z.boolean(),
});

export function toRunDto(
  run: queries.onboarding.OnboardingRun,
  events: readonly queries.onboarding.OnboardingEvent[],
): RunDto {
  const refusal = z.enum(REFUSALS).safeParse(run.refusal);
  const summary = runSummarySchema.safeParse(run.summary);
  return {
    id: run.id,
    sourceUrl: run.sourceUrl,
    status: run.status,
    refusal: refusal.success ? refusal.data : null,
    startedAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    summary: run.status === 'ready' && summary.success ? summary.data : null,
    // A line this code cannot read is left out of the feed rather than shown wrongly.
    feed: events.flatMap((event) => {
      const line = progressSchema.safeParse({ code: event.code, facts: event.facts });
      return line.success
        ? [{ seq: event.seq, at: event.createdAt.toISOString(), line: line.data }]
        : [];
    }),
  };
}

export const onboardingStart = defineCommand({
  name: 'onboarding.start',
  summary: 'Start reading the studio’s current website, to build a draft of its new one from it.',
  input: z.strictObject({ url: sourceUrlSchema }),
  output: runDto,
  permission: 'onboarding:run',
  effect: 'write',
  async handler(ctx, input) {
    const latest = await queries.onboarding.latestRun(ctx.tx);
    if (latest !== undefined && !ENDED.includes(latest.status)) {
      const age = ctx.now.getTime() - latest.createdAt.getTime();
      if (age < ATTEMPTS.staleMinutes * 60_000) throw new CommandError('conflict', 'run_under_way');
      // Its job is gone. It ends here, so the studio is not locked out by it for ever.
      await queries.onboarding.advanceRun(ctx.tx, latest.id, { status: 'failed' }, ctx.now);
      await queries.onboarding.appendEvent(ctx.tx, {
        studioId: ctx.studioId,
        runId: latest.id,
        code: 'failed',
        facts: {},
      });
    }
    // Every attempt counts, finished or not. No input can lift these limits.
    if ((await queries.onboarding.countRuns(ctx.tx)) >= ATTEMPTS.max) {
      throw new CommandError('conflict', 'attempts_used_up');
    }
    if (
      latest !== undefined &&
      ctx.now.getTime() - latest.createdAt.getTime() < ATTEMPTS.restSeconds * 1000
    ) {
      throw new CommandError('conflict', 'too_soon');
    }
    if (!budgetAfter(await queries.ai.spentBy(ctx.tx, 'platform')).left) {
      throw new CommandError('conflict', 'over_budget');
    }

    const run = await queries.onboarding.insertRun(ctx.tx, {
      studioId: ctx.studioId,
      sourceUrl: input.url,
      createdByType: ctx.actor.kind,
      createdById: actorId(ctx.actor),
      now: ctx.now,
    });
    await ctx.emit('onboarding/run.requested', { studioId: ctx.studioId, runId: run.id });
    ctx.entity('onboarding_run', run.id);
    return toRunDto(run, []);
  },
});

export const onboardingStatus = defineCommand({
  name: 'onboarding.status',
  summary: 'Read the studio’s latest attempt to bring over its website, with its progress feed.',
  input: z.strictObject({}),
  output: z.strictObject({ run: runDto.nullable(), attempts: attemptsDto }),
  permission: 'site:read',
  effect: 'read',
  async handler(ctx) {
    const latest = await queries.onboarding.latestRun(ctx.tx);
    const used = await queries.onboarding.countRuns(ctx.tx);
    const restUntil =
      latest === undefined ? 0 : latest.createdAt.getTime() + ATTEMPTS.restSeconds * 1000;
    return {
      run:
        latest === undefined
          ? null
          : toRunDto(latest, await queries.onboarding.listEvents(ctx.tx, latest.id)),
      attempts: {
        used,
        max: ATTEMPTS.max,
        nextAt: restUntil > ctx.now.getTime() ? new Date(restUntil).toISOString() : null,
        budgetLeft: budgetAfter(await queries.ai.spentBy(ctx.tx, 'platform')).left,
      },
    };
  },
});
