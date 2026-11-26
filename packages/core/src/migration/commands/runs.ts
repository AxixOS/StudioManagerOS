/**
 * A move from the old system (ADR 0062), as the owner sees it: ask what the
 * old system holds, read the counts, and ask for the import, which runs only
 * once a person approves it. The jobs app counts, imports and finishes.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { IMPORT_KINDS, reportOf, type ImportReport } from '../domain/report.ts';

const countsSchema = z.record(z.string(), z.int().min(0));

const runDto = z.strictObject({
  id: z.uuid(),
  status: z.enum(['surveying', 'surveyed', 'importing', 'done', 'failed']),
  survey: countsSchema.nullable(),
  report: z.record(z.string(), z.unknown()).nullable(),
  failure: z.string().nullable(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});

const dtoOf = (run: NonNullable<Awaited<ReturnType<typeof queries.migration.findRun>>>) => ({
  id: run.id,
  status: run.status,
  survey: countsSchema.nullable().catch(null).parse(run.survey),
  report: z.record(z.string(), z.unknown()).nullable().catch(null).parse(run.report),
  failure: run.failure,
  createdAt: run.createdAt.toISOString(),
  finishedAt: run.finishedAt?.toISOString() ?? null,
});

export const migrationStatus = defineCommand({
  name: 'migration.status',
  summary: 'Read the latest move from the old system: what it held and what was imported.',
  input: z.strictObject({}),
  output: z.strictObject({ run: runDto.nullable() }),
  permission: 'migration:run',
  effect: 'read',
  category: 'data-export',
  async handler(ctx) {
    const run = await queries.migration.latestRun(ctx.tx);
    return { run: run === undefined ? null : dtoOf(run) };
  },
});

export const migrationSurvey = defineCommand({
  name: 'migration.survey',
  summary: 'Ask the jobs app to count what the old system and the content pack hold.',
  input: z.strictObject({}),
  output: z.strictObject({ runId: z.uuid() }),
  permission: 'migration:run',
  effect: 'write',
  category: 'data-export',
  async handler(ctx) {
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'owner_only');
    const latest = await queries.migration.latestRun(ctx.tx);
    if (latest?.status === 'importing') throw new CommandError('conflict', 'import_running');
    const run = await queries.migration.insertRun(ctx.tx, {
      studioId: ctx.studioId,
      requestedBy: ctx.actor.userId,
    });
    await ctx.emit('migration/survey', { studioId: ctx.studioId, runId: run.id });
    ctx.entity('migration', run.id);
    return { runId: run.id };
  },
});

export const migrationRecordSurvey = defineCommand({
  name: 'migration.record-survey',
  summary: 'Keep what the old system and the pack hold, by kind, or why they could not be read.',
  input: z.strictObject({
    runId: z.uuid(),
    outcome: z.union([
      z.strictObject({ survey: countsSchema }),
      z.strictObject({ failure: z.enum(['no_source', 'source_unreadable', 'no_pack']) }),
    ]),
  }),
  output: z.strictObject({ ok: z.literal(true) }),
  permission: 'migration:import',
  effect: 'write',
  category: 'data-export',
  async handler(ctx, { runId, outcome }) {
    const run = await queries.migration.lockRun(ctx.tx, runId);
    if (run === undefined) throw new CommandError('not_found', 'run');
    if (run.status !== 'surveying') throw new CommandError('conflict', 'not_surveying');
    await queries.migration.settleSurvey(ctx.tx, runId, outcome, ctx.now);
    return { ok: true as const };
  },
});

export const migrationImport = defineCommand({
  name: 'migration.import',
  summary:
    'Import what the old system holds into the studio: clients, invoices, vouchers, pages and posts.',
  input: z.strictObject({ runId: z.uuid() }),
  output: z.strictObject({ runId: z.uuid() }),
  permission: 'migration:run',
  // It issues the old invoices again, as they were issued: the strongest effect it has.
  effect: 'issue',
  category: 'data-export',
  async preview(ctx, { runId }) {
    const run = await queries.migration.findRun(ctx.tx, runId);
    const survey = countsSchema.catch({}).parse(run?.survey ?? {});
    return {
      facts: IMPORT_KINDS.map((kind) => ({
        key: kind,
        value: String(survey[kind] ?? 0),
      })),
    };
  },
  async handler(ctx, { runId }) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    const run = await queries.migration.lockRun(ctx.tx, runId);
    if (run === undefined) throw new CommandError('not_found', 'run');
    if (run.status !== 'surveyed') throw new CommandError('conflict', 'not_surveyed');
    await queries.migration.startImport(ctx.tx, runId, ctx.approvalId);
    await ctx.emit('migration/import', { studioId: ctx.studioId, runId });
    ctx.entity('migration', runId);
    return { runId };
  },
});

export const migrationFinish = defineCommand({
  name: 'migration.finish',
  summary: 'Close an import with what it imported and skipped, against what the source held.',
  input: z.strictObject({ runId: z.uuid(), failure: z.string().max(60).optional() }),
  output: z.strictObject({ report: z.record(z.string(), z.unknown()) }),
  permission: 'migration:import',
  effect: 'write',
  category: 'data-export',
  async handler(ctx, { runId, failure }) {
    const run = await queries.migration.lockRun(ctx.tx, runId);
    if (run === undefined) throw new CommandError('not_found', 'run');
    if (run.status !== 'importing') throw new CommandError('conflict', 'not_importing');
    const report: ImportReport = reportOf(
      countsSchema.catch({}).parse(run.survey ?? {}),
      await queries.migration.countRecords(ctx.tx, runId),
      await queries.migration.skipsOf(ctx.tx, runId),
    );
    await queries.migration.finishRun(
      ctx.tx,
      runId,
      failure === undefined ? { report } : { failure, report },
      ctx.now,
    );
    // The photographs came over as records: their bytes follow from the old store, by a job.
    if (failure === undefined && (report['gallery-images']?.imported ?? 0) > 0) {
      await ctx.emit('migration/copy', { studioId: ctx.studioId, runId });
    }
    return { report };
  },
});
