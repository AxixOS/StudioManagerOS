/**
 * A move from the old system (ADR 0062), as the jobs app carries it out:
 * count what the old database copy and the content pack hold, then, once the
 * owner approved the import, read them kind by kind and hand each batch to
 * `migration.import-batch`. Every step is a batch: a retried step meets its
 * rows again and the command passes over what is written.
 *
 * The old database is only read, in read-only transactions. Its rows are the
 * studio's clients and never leave the job but through the commands.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { commands, parseEvent } from '@studio/core';
import {
  documentOf,
  KINDS,
  OLD_TABLES,
  packPageSchema,
  packSiteSchema,
  privateReviewsSchema,
  type Kind,
} from '@studio/core/migration';
import { connectOldSystem, type OldSystem } from '@studio/db/old-system';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';
import { outlineFragment } from './outline.ts';

/** An old row's id as text: a uuid or a number. */
const idOf = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

type Deps = Pick<Container, 'kernel' | 'env'>;
const BATCH = 50;

/** The pack's pages as the batch command takes them: German first, so a translation finds its page. */
export function packRows(
  packDir: string,
  privateDir: string | undefined,
): Record<string, unknown>[] {
  const reviewsFile = privateDir === undefined ? undefined : join(privateDir, 'reviews.json');
  const reviews =
    reviewsFile !== undefined && existsSync(reviewsFile)
      ? privateReviewsSchema.parse(JSON.parse(readFileSync(reviewsFile, 'utf8')))
      : undefined;
  return readdirSync(join(packDir, 'pages'))
    .filter((file) => file.endsWith('.json'))
    .map((file) =>
      packPageSchema.parse(JSON.parse(readFileSync(join(packDir, 'pages', file), 'utf8'))),
    )
    .sort((a, b) => Number(a.translationOf !== undefined) - Number(b.translationOf !== undefined))
    .map((page) => ({
      id: page.path,
      path: page.path,
      locale: page.locale,
      navOrder: page.navOrder ?? null,
      translationOf: page.translationOf ?? null,
      document: documentOf(page, reviews),
    }));
}

/** Where the pack's private part is kept: beside it in `.local`, never in the repository. */
const privateDirOf = (packDir: string): string =>
  join(packDir, '..', '..', '.local', 'migration', basename(packDir));

export async function surveyRun(c: Deps, studioId: string, runId: string): Promise<void> {
  const jobs = asJobs(studioId);
  const settle = (
    outcome:
      | { survey: Record<string, number> }
      | { failure: 'no_source' | 'source_unreadable' | 'no_pack' },
  ) => runAsJobs(c.kernel.run(commands.migration.recordSurvey, { runId, outcome }, jobs));
  const { MIGRATION_SOURCE_URL: url, MIGRATION_PACK_DIR: packDir } = c.env;
  if (url === undefined) {
    await settle({ failure: 'no_source' });
    return;
  }
  if (packDir === undefined || !existsSync(join(packDir, 'pages'))) {
    await settle({ failure: 'no_pack' });
    return;
  }
  const old = connectOldSystem(url);
  try {
    const survey: Record<string, number> = {
      pages: readdirSync(join(packDir, 'pages')).filter((file) => file.endsWith('.json')).length,
      site: existsSync(join(packDir, 'site.json')) ? 1 : 0,
    };
    for (const kind of KINDS) survey[kind] = (await old.count(OLD_TABLES[kind].table)) ?? 0;
    await settle({ survey });
  } catch {
    await settle({ failure: 'source_unreadable' });
  } finally {
    await old.close();
  }
}

/** A page of old rows of one kind, with what is read with them (an invoice's lines and payments). */
async function oldRows(old: OldSystem, kind: Kind, after: string | null) {
  const spec = OLD_TABLES[kind];
  const rows = await old.page(spec.table, spec.columns, after, BATCH);
  const ids = rows.map((row) => idOf(row.id));
  for (const [name, joined] of Object.entries(spec.with ?? {})) {
    // The key is read too, whether the mapper asks for it or not: it is how a line finds its row.
    const columns = [...new Set([...joined.columns, joined.key])];
    const found = await old.rowsWhere(joined.table, columns, joined.key, ids);
    for (const row of rows)
      row[name] = found.filter((item) => idOf(item[joined.key]) === idOf(row.id));
  }
  // A post's stored HTML becomes an outline here: the command layer reads no HTML.
  if (kind === 'posts') {
    for (const row of rows) {
      const html =
        typeof row.content_html === 'string' && row.content_html !== ''
          ? row.content_html
          : row.content;
      row.outline = outlineFragment(typeof html === 'string' ? html : '');
    }
  }
  return rows;
}

/** What the import needs of Inngest's step tools: a step that runs once and is remembered. */
interface Steps {
  run(id: string, work: () => Promise<unknown>): Promise<unknown>;
}

export async function importRun(
  c: Deps,
  studioId: string,
  runId: string,
  step: Steps,
): Promise<void> {
  const jobs = asJobs(studioId);
  const batch = (kind: string, rows: Record<string, unknown>[]) =>
    runAsJobs(c.kernel.run(commands.migration.importBatch, { runId, kind, rows } as never, jobs));
  const { MIGRATION_SOURCE_URL: url, MIGRATION_PACK_DIR: packDir } = c.env;
  if (url === undefined || packDir === undefined) {
    await step.run('finish without a source', () =>
      runAsJobs(c.kernel.run(commands.migration.finish, { runId, failure: 'no_source' }, jobs)),
    );
    return;
  }

  // 1. The old site's pages and its footer, from the content pack.
  const privateDir = c.env.MIGRATION_PRIVATE_DIR ?? privateDirOf(packDir);
  const pages = packRows(packDir, privateDir);
  for (let at = 0; at < pages.length; at += BATCH) {
    await step.run(`pages ${String(at)}`, () => batch('pages', pages.slice(at, at + BATCH)));
  }
  const siteFile = join(packDir, 'site.json');
  if (existsSync(siteFile)) {
    const site = packSiteSchema.parse(JSON.parse(readFileSync(siteFile, 'utf8')));
    await step.run('site', () => batch('site', [{ id: 'site', footer: site.footer }]));
  }

  // 2. The old database, kind by kind in the order of their dependencies, a page at a time.
  for (const kind of KINDS) {
    let after: string | null = null;
    for (;;) {
      const from: string | null = after;
      // The id the next page starts after, or `null` when the kind is read to its end.
      const last = (await step.run(`${kind} after ${from ?? 'start'}`, async () => {
        const old = connectOldSystem(url);
        try {
          const rows = await oldRows(old, kind, from);
          if (rows.length > 0) await batch(kind, rows);
          return rows.length < BATCH ? null : idOf(rows.at(-1)?.id);
        } finally {
          await old.close();
        }
      })) as string | null;
      if (last === null) break;
      after = last;
    }
  }
  await step.run('finish', () =>
    runAsJobs(c.kernel.run(commands.migration.finish, { runId }, jobs)),
  );
}

export const migrationSurvey = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'migration.survey',
      name: 'Count what the old system holds',
      triggers: [{ event: 'migration/survey' }],
      retries: 3,
      idempotency: 'event.data.runId',
      concurrency: [{ limit: 2 }],
    },
    async ({ event, step }) => {
      const { studioId, runId } = parseEvent('migration/survey', event.data);
      await step.run('count', () => surveyRun(c, studioId, runId));
    },
  );

export const migrationImport = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'migration.import',
      name: 'Import a studio from the old system',
      triggers: [{ event: 'migration/import' }],
      retries: 5,
      idempotency: 'event.data.runId',
      concurrency: [{ limit: 1 }],
      onFailure: ({ event }) => {
        const { studioId, runId } = parseEvent('migration/import', event.data.event.data);
        return runAsJobs(
          c.kernel.run(
            commands.migration.finish,
            { runId, failure: 'import_failed' },
            asJobs(studioId),
          ),
        ).then(() => undefined);
      },
    },
    async ({ event, step }) => {
      const { studioId, runId } = parseEvent('migration/import', event.data);
      await importRun(c, studioId, runId, step);
    },
  );
