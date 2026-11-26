/**
 * The steps of a run that only the jobs app may take (ADR 0007: commands write
 * facts, jobs act on them). The job fetches, asks a model and copies files;
 * every decision about what may be believed is made here.
 *
 * In particular `onboarding.keep-facts` takes a model's raw answer and stores
 * only what `confirm()` finds on the pages the reader kept. The job cannot hand
 * in a fact directly: there is no command that would take one.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, type CommandContext } from '../../kernel/index.ts';
import { confirm } from '../domain/confirm.ts';
import { extractionSchema, READER, siteFactsSchema, type ReadPage } from '../domain/facts.ts';
import { progressSchema, REFUSALS, type Progress } from '../domain/progress.ts';

const ENDED = ['ready', 'refused', 'failed'];
const runInput = z.strictObject({ runId: z.uuid() });

/** A run the job may still work on. One that has ended is not touched again. */
export async function runUnderWay(
  tx: StudioTx,
  runId: string,
): Promise<queries.onboarding.OnboardingRun> {
  const run = await queries.onboarding.findRun(tx, runId);
  if (run === undefined) throw new CommandError('not_found', 'run');
  if (ENDED.includes(run.status)) throw new CommandError('conflict', 'run_ended');
  return run;
}

export const note = (ctx: CommandContext, runId: string, line: Progress): Promise<unknown> =>
  queries.onboarding.appendEvent(ctx.tx, {
    studioId: ctx.studioId,
    runId,
    code: line.code,
    facts: line.facts,
  });

export async function readPagesOf(tx: StudioTx, runId: string): Promise<ReadPage[]> {
  const rows = await queries.onboarding.listReadPages(tx, runId);
  return rows.map(({ url, title, text }) => ({ url, title, text }));
}

export const onboardingJob = defineCommand({
  name: 'onboarding.job',
  summary: 'Load what the job needs to work on one run: its address and how far it has come.',
  input: runInput,
  output: z.strictObject({
    runId: z.uuid(),
    /** `false` when the run has ended and there is nothing left to do. */
    underWay: z.boolean(),
    sourceUrl: z.string(),
    studioName: z.string(),
    pages: z.int(),
  }),
  permission: 'onboarding:work',
  effect: 'read',
  async handler(ctx, { runId }) {
    const run = await queries.onboarding.findRun(ctx.tx, runId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (run === undefined || studio === undefined) throw new CommandError('not_found', 'run');
    return {
      runId,
      underWay: !ENDED.includes(run.status),
      sourceUrl: run.sourceUrl,
      studioName: studio.name,
      pages: (await queries.onboarding.listReadPages(ctx.tx, runId)).length,
    };
  },
});

export const onboardingNote = defineCommand({
  name: 'onboarding.note',
  summary: 'Add a counted fact to a run’s progress feed, or move the run on to its next stage.',
  input: runInput
    .extend({
      line: progressSchema.optional(),
      /** The stage the run is in from now on. */
      stage: z.enum(['reading', 'understanding', 'collecting', 'composing']).optional(),
    })
    .refine((input) => input.line !== undefined || input.stage !== undefined, 'nothing_to_note'),
  output: runInput,
  permission: 'onboarding:work',
  effect: 'write',
  async handler(ctx, { runId, line, stage }) {
    await runUnderWay(ctx.tx, runId);
    // How a run ends is not a note: `onboarding.refuse` and `onboarding.compose` say that.
    if (line?.code === 'refused' || line?.code === 'failed' || line?.code === 'draft') {
      throw new CommandError('invalid_input', 'not_a_note');
    }
    if (stage !== undefined) {
      await queries.onboarding.advanceRun(ctx.tx, runId, { status: stage }, ctx.now);
    }
    if (line !== undefined) await note(ctx, runId, line);
    ctx.entity('onboarding_run', runId);
    return { runId };
  },
});

export const onboardingKeepPages = defineCommand({
  name: 'onboarding.keep-pages',
  summary: 'Keep the pages the reader saw on the studio’s website.',
  input: runInput.extend({
    pages: z
      .array(
        z.strictObject({
          url: z.url().max(2000),
          title: z.string().max(300),
          text: z.string().max(READER.pageTextLimit),
        }),
      )
      .max(READER.maxPages),
    /** Pages the site asks robots not to read, or that could not be fetched. */
    skipped: z.int().min(0).max(10_000),
    /** Pages on which a script fills in a part that the reader therefore did not get. */
    scripted: z.int().min(0).max(READER.maxPages).default(0),
    /** Pages on which clients' reviews were left out. */
    reviews: z.int().min(0).max(READER.maxPages).default(0),
  }),
  output: z.strictObject({ runId: z.uuid(), characters: z.int(), enough: z.boolean() }),
  permission: 'onboarding:work',
  effect: 'write',
  // The audit entry says how much was read. The text itself is in its own table.
  redact: ({ runId, pages, skipped, scripted, reviews }) => ({
    runId,
    pages: pages.length,
    skipped,
    scripted,
    reviews,
  }),
  async handler(ctx, { runId, pages, skipped, scripted, reviews }) {
    await runUnderWay(ctx.tx, runId);
    await queries.onboarding.insertReadPages(
      ctx.tx,
      pages.map((page) => ({ studioId: ctx.studioId, runId, ...page })),
    );
    const kept = await readPagesOf(ctx.tx, runId);
    const characters = kept.reduce((sum, page) => sum + page.text.trim().length, 0);
    await note(ctx, runId, {
      code: 'read',
      facts: { pages: kept.length, skipped, scripted, reviews },
    });
    ctx.entity('onboarding_run', runId);
    return { runId, characters, enough: characters >= READER.minUsableCharacters };
  },
});

export const onboardingPages = defineCommand({
  name: 'onboarding.pages',
  summary: 'Read back the pages the reader kept, to show them to a model.',
  input: runInput,
  output: z.strictObject({
    pages: z.array(z.strictObject({ url: z.string(), title: z.string(), text: z.string() })),
  }),
  permission: 'onboarding:work',
  effect: 'read',
  async handler(ctx, { runId }) {
    await runUnderWay(ctx.tx, runId);
    return { pages: await readPagesOf(ctx.tx, runId) };
  },
});

export const onboardingKeepFacts = defineCommand({
  name: 'onboarding.keep-facts',
  summary: 'Hold a model’s reading of the pages against the pages, and keep what they really say.',
  input: runInput.extend({ extraction: extractionSchema }),
  output: z.strictObject({
    runId: z.uuid(),
    facts: siteFactsSchema,
    leftOut: z.strictObject({ services: z.int(), prices: z.int(), details: z.int() }),
    /** `false`: nothing was confirmed that a site could be built from, and the run was refused. */
    enough: z.boolean(),
  }),
  permission: 'onboarding:work',
  effect: 'write',
  // What a model claimed is not evidence of anything. The audit entry keeps the counts.
  redact: ({ runId, extraction }) => ({ runId, claimedServices: extraction.services.length }),
  async handler(ctx, { runId, extraction }) {
    await runUnderWay(ctx.tx, runId);
    const { facts, leftOut } = confirm(extraction, await readPagesOf(ctx.tx, runId));
    ctx.entity('onboarding_run', runId);

    if (leftOut.services + leftOut.prices + leftOut.details > 0) {
      await note(ctx, runId, { code: 'left_out', facts: leftOut });
    }
    if (facts.services.length === 0 && facts.about.length === 0) {
      await queries.onboarding.advanceRun(
        ctx.tx,
        runId,
        { status: 'refused', refusal: 'too_little' },
        ctx.now,
      );
      await note(ctx, runId, { code: 'refused', facts: { reason: 'too_little' } });
      return { runId, facts, leftOut, enough: false };
    }

    await queries.onboarding.advanceRun(ctx.tx, runId, { status: 'collecting', facts }, ctx.now);
    await note(ctx, runId, {
      code: 'services',
      facts: {
        names: facts.services.slice(0, 3).map((service) => service.name),
        more: Math.max(0, facts.services.length - 3),
        priced: facts.services.filter((service) => service.prices.length > 0).length,
      },
    });
    return { runId, facts, leftOut, enough: true };
  },
});

export const onboardingRefuse = defineCommand({
  name: 'onboarding.refuse',
  summary: 'End a run because nothing can be built, and say exactly why.',
  input: runInput.extend({ reason: z.enum(REFUSALS) }),
  output: runInput,
  permission: 'onboarding:work',
  effect: 'write',
  async handler(ctx, { runId, reason }) {
    await runUnderWay(ctx.tx, runId);
    await queries.onboarding.advanceRun(
      ctx.tx,
      runId,
      { status: 'refused', refusal: reason },
      ctx.now,
    );
    await note(ctx, runId, { code: 'refused', facts: { reason } });
    ctx.entity('onboarding_run', runId);
    return { runId };
  },
});

export const onboardingFail = defineCommand({
  name: 'onboarding.fail',
  summary: 'End a run because something of ours broke.',
  input: runInput,
  output: runInput,
  permission: 'onboarding:work',
  effect: 'write',
  async handler(ctx, { runId }) {
    const run = await queries.onboarding.findRun(ctx.tx, runId);
    if (run === undefined) throw new CommandError('not_found', 'run');
    // Asked twice (a failure handler can be), the second time finds it ended.
    if (!ENDED.includes(run.status)) {
      await queries.onboarding.advanceRun(ctx.tx, runId, { status: 'failed' }, ctx.now);
      await note(ctx, runId, { code: 'failed', facts: {} });
    }
    ctx.entity('onboarding_run', runId);
    return { runId };
  },
});
