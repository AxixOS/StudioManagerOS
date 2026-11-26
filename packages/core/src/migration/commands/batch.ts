/**
 * One batch of an import (ADR 0062): rows of one kind, as the jobs app read
 * them, written under the approval of the run's proposal. A row already met by
 * an earlier batch or run is passed over, so a retried step writes nothing
 * twice; a row that cannot be imported is recorded with the code why.
 *
 * Nothing here sends, charges or publishes: the pages wait for the owner's
 * publication of the site, and no email goes to an imported client.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import {
  actorId,
  CommandError,
  defineCommand,
  uuidv7,
  type CommandContext,
} from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { pageDocumentSchema, PAGE_SCHEMA_VERSION } from '../../site/domain/document.ts';
import { footerTextSchema } from '../../site/domain/footer.ts';
import { DEFAULT_LOOK } from '../../site/domain/look.ts';
import { pagePathSchema } from '../../site/domain/path.ts';
import { MAPPERS } from '../domain/map.ts';
import { lineSchema } from '../domain/outline.ts';
import { IMPORT_KINDS, sourceTableOf, type ImportKind } from '../domain/report.ts';
import { writeMapped, type WriteContext, type Written } from './writers.ts';

/** What the jobs app makes of a pack page: its document, ready for the vocabulary. */
const packPageRow = z.strictObject({
  id: z.string(),
  path: pagePathSchema,
  locale: localeSchema,
  navOrder: z.int().min(0).max(999).nullable(),
  translationOf: z.string().nullable(),
  document: pageDocumentSchema,
});

const packSiteRow = z.strictObject({
  id: z.literal('site'),
  footer: z.partialRecord(localeSchema, footerTextSchema),
});

async function writePage(ctx: CommandContext, raw: unknown): Promise<Written> {
  const row = packPageRow.safeParse(raw);
  if (!row.success) return { skipped: 'page_invalid' };
  const { path, locale, navOrder, translationOf, document } = row.data;
  if ((await queries.site.findPageByPath(ctx.tx, path)) !== undefined)
    return { skipped: 'path_taken' };
  // A translation joins the group of the page it translates, imported in an earlier row.
  const original =
    translationOf === null ? undefined : await queries.site.findPageByPath(ctx.tx, translationOf);
  const page = await queries.site.insertPage(ctx.tx, {
    studioId: ctx.studioId,
    groupId: original?.groupId ?? uuidv7(ctx.now),
    locale,
    kind: 'page',
    path,
    navOrder,
  });
  await queries.site.insertPageVersion(ctx.tx, {
    studioId: ctx.studioId,
    pageId: page.id,
    version: 1,
    schemaVersion: PAGE_SCHEMA_VERSION,
    ...document,
    createdByType: ctx.actor.kind,
    createdById: actorId(ctx.actor),
  });
  return { targetId: page.id };
}

async function writeSite(ctx: CommandContext, raw: unknown): Promise<Written> {
  const row = packSiteRow.safeParse(raw);
  if (!row.success) return { skipped: 'site_invalid' };
  const saved = await queries.site.saveSiteFooter(ctx.tx, {
    studioId: ctx.studioId,
    footer: row.data.footer,
    defaultLook: DEFAULT_LOOK,
    now: ctx.now,
  });
  return { targetId: saved.id };
}

export const migrationImportBatch = defineCommand({
  name: 'migration.import-batch',
  summary: 'Write one batch of rows of one kind from the old system or the content pack.',
  input: z.strictObject({
    runId: z.uuid(),
    kind: z.enum(IMPORT_KINDS as [ImportKind, ...ImportKind[]]),
    rows: z.array(z.record(z.string(), z.unknown())).min(1).max(100),
  }),
  output: z.strictObject({ imported: z.int(), skipped: z.int(), passed: z.int() }),
  permission: 'migration:import',
  effect: 'write',
  category: 'data-export',
  async handler(ctx, { runId, kind, rows }) {
    const run = await queries.migration.lockRun(ctx.tx, runId);
    if (run === undefined) throw new CommandError('not_found', 'run');
    if (run.status !== 'importing' || run.approvalId === null) {
      throw new CommandError('conflict', 'not_importing');
    }
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    const locale = localeSchema.catch('de').parse(studio.defaultLocale);
    const context: WriteContext = {
      ctx,
      runId,
      approvalId: run.approvalId,
      currency: studio.currency,
      locale,
      timeZone: studio.timeZone,
      // The rate a session voucher of the old system is taxed at: Austria's standard rate (⚖, ADR 0052).
      rateBp: 2000,
    };
    const table = sourceTableOf(kind);
    // An old row's id is a uuid, a number or the pack's address: as text, or nothing.
    const ids = rows.map((row) =>
      typeof row.id === 'string' || typeof row.id === 'number' ? String(row.id) : '',
    );
    const seen = await queries.migration.seenOf(ctx.tx, runId, table, ids);
    let imported = 0;
    let skipped = 0;
    for (const [index, row] of rows.entries()) {
      const sourceId = ids[index] ?? '';
      if (sourceId === '' || seen.has(sourceId)) continue;
      seen.add(sourceId);
      let written: Written;
      if (kind === 'pages') written = await writePage(ctx, row);
      else if (kind === 'site') written = await writeSite(ctx, row);
      else {
        const mapped = MAPPERS[kind](row, { currency: studio.currency, locale });
        // A post comes with the outline the jobs app read from its HTML: the mapper reads the row's
        // own columns only, so the outline is handed on here, checked like everything else.
        const value =
          mapped.ok && kind === 'posts'
            ? { ...mapped.value, outline: z.array(lineSchema).catch([]).parse(row.outline) }
            : mapped.ok
              ? mapped.value
              : undefined;
        written = mapped.ok
          ? await writeMapped(context, kind, value, mapped.needs, sourceId)
          : { skipped: mapped.code };
      }
      await queries.migration.insertRecord(ctx.tx, {
        studioId: ctx.studioId,
        runId,
        sourceTable: table,
        sourceId,
        targetId: 'targetId' in written ? written.targetId : null,
        skipped: 'skipped' in written ? written.skipped.slice(0, 60) : null,
      });
      if ('targetId' in written) imported += 1;
      else skipped += 1;
    }
    return { imported, skipped, passed: rows.length - imported - skipped };
  },
});
