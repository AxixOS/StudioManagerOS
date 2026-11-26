/**
 * Reading pages and working on them. Nothing here reaches the public: a new
 * page and a saved draft stay inside the admin until somebody publishes.
 */
import { isUniqueViolation, queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand, uuidv7 } from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { PAGE_SCHEMA_VERSION, pageDocumentSchema, pageKindSchema } from '../domain/document.ts';
import { pagePathSchema } from '../domain/path.ts';
import { pageLineDto, pageVersionDto, toDocument, toPageLineDto } from './dto.ts';
import { assertPicturesReady } from './pictures.ts';

/** The admin's line for one page, read back after a change. */
export async function pageLine(tx: StudioTx, pageId: string): Promise<z.infer<typeof pageLineDto>> {
  const summary = (await queries.site.listPages(tx)).find((entry) => entry.page.id === pageId);
  if (summary === undefined) throw new CommandError('not_found', 'page');
  const draft = await queries.pageDrafts.findPageDraft(tx, pageId);
  const schedule = (await queries.pageSchedules.listScheduleLines(tx)).find(
    (line) => line.pageId === pageId,
  );
  return toPageLineDto(summary, draft !== undefined, schedule);
}

export const pageList = defineCommand({
  name: 'page.list',
  summary: 'List the pages of the public site, with what is live and what is newer.',
  input: z.strictObject({}),
  output: z.strictObject({ pages: z.array(pageLineDto) }),
  permission: 'site:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const drafted = new Set(await queries.pageDrafts.listDraftedPageIds(ctx.tx));
    const pages = await queries.site.listPages(ctx.tx);
    const schedules = new Map(
      (await queries.pageSchedules.listScheduleLines(ctx.tx)).map((line) => [line.pageId, line]),
    );
    return {
      pages: pages.map((summary) =>
        toPageLineDto(summary, drafted.has(summary.page.id), schedules.get(summary.page.id)),
      ),
    };
  },
});

export const pageGet = defineCommand({
  name: 'page.get',
  summary: 'Read one version of a page: the newest, or the one that is named.',
  input: z.strictObject({ pageId: z.uuid(), version: z.int().min(1).optional() }),
  output: pageVersionDto,
  permission: 'site:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, input) {
    const page = await queries.site.findPage(ctx.tx, input.pageId);
    if (page === undefined) throw new CommandError('not_found', 'page');
    const version =
      input.version === undefined
        ? await queries.site.latestPageVersion(ctx.tx, page.id)
        : await queries.site.findPageVersion(ctx.tx, page.id, input.version);
    if (version === undefined) throw new CommandError('not_found', 'version');
    return {
      pageId: page.id,
      locale: localeSchema.parse(page.locale),
      path: page.path,
      version: version.version,
      live: page.publishedVersionId === version.id,
      document: toDocument(version),
    };
  },
});

export const pageCreate = defineCommand({
  name: 'page.create',
  summary: 'Add a page to the site as a draft, at an address of its own.',
  input: z.strictObject({
    locale: localeSchema,
    /** A page of the site unless it says otherwise. */
    kind: pageKindSchema.default('page'),
    path: pagePathSchema,
    /** Where the page stands in the menu, or `null` to keep it out of the menu. */
    navOrder: z.int().min(0).max(999).nullable(),
    /** The page this one is a translation of. */
    translationOf: z.uuid().optional(),
    document: pageDocumentSchema,
  }),
  output: pageLineDto,
  permission: 'site:edit',
  effect: 'write',
  async handler(ctx, input) {
    let groupId = uuidv7(ctx.now);
    if (input.translationOf !== undefined) {
      const original = await queries.site.findPage(ctx.tx, input.translationOf);
      if (original === undefined) throw new CommandError('not_found', 'translation_of');
      const siblings = await queries.site.listPagesInGroup(ctx.tx, original.groupId);
      if (siblings.some((page) => page.locale === input.locale)) {
        throw new CommandError('conflict', 'translation_exists');
      }
      groupId = original.groupId;
    }
    if ((await queries.site.findPageByPath(ctx.tx, input.path)) !== undefined) {
      throw new CommandError('conflict', 'path_taken');
    }
    // A landing page and a blog post stand in no menu: one is arrived at, the other is listed.
    if (input.kind !== 'page' && input.navOrder !== null) {
      throw new CommandError('conflict', 'not_for_the_menu');
    }
    await assertPicturesReady(ctx.tx, input.document.blocks);
    try {
      const page = await queries.site.insertPage(ctx.tx, {
        studioId: ctx.studioId,
        groupId,
        locale: input.locale,
        kind: input.kind,
        path: input.path,
        navOrder: input.navOrder,
      });
      await queries.site.insertPageVersion(ctx.tx, {
        studioId: ctx.studioId,
        pageId: page.id,
        version: 1,
        schemaVersion: PAGE_SCHEMA_VERSION,
        ...input.document,
        createdByType: ctx.actor.kind,
        createdById: actorId(ctx.actor),
      });
      ctx.entity('page', page.id);
      return await pageLine(ctx.tx, page.id);
    } catch (error) {
      // Two people adding the same address at the same moment: one of them is told.
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'path_taken');
      throw error;
    }
  },
});

/**
 * Cuts a new version of a page: a finished page that stays as it is from now
 * on. The save names the version it was based on: if somebody cut one in
 * between, it is refused instead of silently replacing their work (the old
 * editor overwrote text typed during a save).
 *
 * While the page has a working copy, the next version can only be cut from it:
 * the save names the working copy's revision too, and the working copy is gone
 * afterwards, because the version now holds everything it held (ADR 0037).
 */
export const pageSaveDraft = defineCommand({
  name: 'page.save-draft',
  summary: 'Save a page as a new draft version, without publishing it.',
  input: z.strictObject({
    pageId: z.uuid(),
    baseVersion: z.int().min(1),
    /** The revision of the working copy this version is cut from, when the page has one. */
    draftRevision: z.int().min(1).optional(),
    document: pageDocumentSchema,
  }),
  output: z.strictObject({ pageId: z.uuid(), version: z.int() }),
  permission: 'site:edit',
  effect: 'draft',
  // The audit entry says which page and which version; the content itself is in the version.
  redact: ({ pageId, baseVersion, draftRevision }) => ({ pageId, baseVersion, draftRevision }),
  async handler(ctx, input) {
    const latest = await queries.site.latestPageVersion(ctx.tx, input.pageId);
    if (latest === undefined) throw new CommandError('not_found', 'page');
    if (latest.version !== input.baseVersion) throw new CommandError('conflict', 'stale_version');
    const draft = await queries.pageDrafts.findPageDraft(ctx.tx, input.pageId);
    // Somebody's typing waits in the working copy. A version cut past it would bury that typing.
    if (draft !== undefined && input.draftRevision === undefined) {
      throw new CommandError('conflict', 'draft_open');
    }
    if (draft?.revision !== input.draftRevision) throw new CommandError('conflict', 'stale_draft');
    await assertPicturesReady(ctx.tx, input.document.blocks);
    try {
      const saved = await queries.site.insertPageVersion(ctx.tx, {
        studioId: ctx.studioId,
        pageId: input.pageId,
        version: latest.version + 1,
        schemaVersion: PAGE_SCHEMA_VERSION,
        ...input.document,
        createdByType: ctx.actor.kind,
        createdById: actorId(ctx.actor),
      });
      // Gone only if it is still the revision the version was cut from. If somebody
      // typed in this very moment, nothing was cut: the whole save is undone.
      if (
        draft !== undefined &&
        !(await queries.pageDrafts.deletePageDraft(ctx.tx, input.pageId, draft.revision))
      ) {
        throw new CommandError('conflict', 'stale_draft');
      }
      ctx.entity('page', input.pageId);
      return { pageId: input.pageId, version: saved.version };
    } catch (error) {
      // Two saves based on the same version, at the same moment: the second is stale.
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'stale_version');
      throw error;
    }
  },
});
