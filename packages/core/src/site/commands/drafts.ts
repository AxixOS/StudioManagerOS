/**
 * A page's working copy (ADR 0037): what the editor opens, what it saves every
 * few seconds, how the page would look, and throwing the working copy away.
 *
 * Nothing here reaches the public and nothing here cuts a version:
 * `page.save-draft` does that, from a finished page.
 */
import { isUniqueViolation, queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { draftDocumentSchema, finishDraft, toDraft } from '../domain/draft.ts';
import { sitePageDto, toDocument } from './dto.ts';
import { draftView } from './view.ts';

/** A page as the editor opens it. */
export const pageDraftDto = z.strictObject({
  pageId: z.uuid(),
  locale: localeSchema,
  path: z.string(),
  /** The newest version. A version cut from this working copy gets the next number. */
  version: z.int(),
  /** The version the public sees, or `null` while the page is not live. */
  publishedVersion: z.int().nullable(),
  /** The working copy's revision, or 0 while the page has none: then `document` is the newest version. */
  revision: z.int().min(0),
  document: draftDocumentSchema,
  /** When the working copy was last saved, and whether somebody else did. */
  savedAt: z.iso.datetime().nullable(),
  savedByOther: z.boolean(),
});
export type PageDraftDto = z.infer<typeof pageDraftDto>;

export const pageDraft = defineCommand({
  name: 'page.draft',
  summary:
    'Read what the editor shows for a page: its working copy, or its newest version when nothing was changed since.',
  input: z.strictObject({ pageId: z.uuid() }),
  output: pageDraftDto,
  permission: 'site:edit',
  effect: 'read',
  async handler(ctx, input) {
    const page = await queries.site.findPage(ctx.tx, input.pageId);
    if (page === undefined) throw new CommandError('not_found', 'page');
    const latest = await queries.site.latestPageVersion(ctx.tx, page.id);
    if (latest === undefined) throw new CommandError('not_found', 'version');
    const live =
      page.publishedVersionId === null
        ? undefined
        : await queries.site.findPageVersionById(ctx.tx, page.publishedVersionId);
    const draft = await queries.pageDrafts.findPageDraft(ctx.tx, page.id);
    return {
      pageId: page.id,
      locale: localeSchema.parse(page.locale),
      path: page.path,
      version: latest.version,
      publishedVersion: live?.version ?? null,
      revision: draft?.revision ?? 0,
      document:
        draft === undefined
          ? toDraft(toDocument(latest))
          : draftDocumentSchema.parse(draft.document),
      savedAt: draft?.updatedAt.toISOString() ?? null,
      savedByOther: draft !== undefined && draft.updatedById !== actorId(ctx.actor),
    };
  },
});

/**
 * The editor's save. It rewrites the page's working copy and names the revision
 * it saw: if somebody else saved in between, it is refused instead of replacing
 * their work. What it is given may be unfinished.
 */
export const pageAutosave = defineCommand({
  name: 'page.autosave',
  summary: 'Save what was typed into a page’s working copy. No version is cut.',
  input: z.strictObject({
    pageId: z.uuid(),
    /** The revision the editor last saw, or 0 while the page has no working copy. */
    baseRevision: z.int().min(0),
    document: draftDocumentSchema,
  }),
  output: z.strictObject({ pageId: z.uuid(), revision: z.int(), savedAt: z.iso.datetime() }),
  permission: 'site:edit',
  effect: 'draft',
  // An editor saves every few seconds. The working copy says who saved last, and
  // the version that is cut from it is audited like any other.
  quiet: true,
  redact: (input) => ({ pageId: input.pageId, baseRevision: input.baseRevision }),
  async handler(ctx, input) {
    if ((await queries.site.findPage(ctx.tx, input.pageId)) === undefined) {
      throw new CommandError('not_found', 'page');
    }
    const write = {
      pageId: input.pageId,
      document: input.document,
      updatedByType: ctx.actor.kind,
      updatedById: actorId(ctx.actor),
      now: ctx.now,
    };
    let saved: queries.pageDrafts.PageDraft | undefined;
    if (input.baseRevision === 0) {
      try {
        saved = await queries.pageDrafts.insertPageDraft(ctx.tx, {
          studioId: ctx.studioId,
          ...write,
        });
      } catch (error) {
        // Somebody else began a working copy of this page in the meantime.
        if (isUniqueViolation(error)) throw new CommandError('conflict', 'stale_draft');
        throw error;
      }
    } else {
      saved = await queries.pageDrafts.rewritePageDraft(ctx.tx, {
        ...write,
        revision: input.baseRevision,
      });
    }
    if (saved === undefined) throw new CommandError('conflict', 'stale_draft');
    ctx.entity('page', input.pageId);
    return {
      pageId: input.pageId,
      revision: saved.revision,
      savedAt: saved.updatedAt.toISOString(),
    };
  },
});

export const pageDiscardDraft = defineCommand({
  name: 'page.discard-draft',
  summary: 'Throw away a page’s working copy. The page is its newest version again.',
  input: z.strictObject({ pageId: z.uuid(), revision: z.int().min(1) }),
  output: z.strictObject({ pageId: z.uuid() }),
  permission: 'site:edit',
  effect: 'write',
  async handler(ctx, input) {
    // Only the working copy the person was looking at: one that moved on holds somebody's newer typing.
    if (!(await queries.pageDrafts.deletePageDraft(ctx.tx, input.pageId, input.revision))) {
      throw new CommandError('conflict', 'stale_draft');
    }
    ctx.entity('page', input.pageId);
    return { pageId: input.pageId };
  },
});

const draftIssueDto = z.strictObject({
  path: z.array(z.union([z.string(), z.int()])),
  code: z.string(),
});

export const pagePreviewDraft = defineCommand({
  name: 'page.preview-draft',
  summary:
    'Read a page as its working copy would look on the site, and what is still missing in it.',
  input: z.strictObject({ pageId: z.uuid() }),
  output: z.strictObject({
    /**
     * The page as the one renderer takes it: the working copy, or the page's
     * newest version while something is missing in the working copy. Nothing
     * unfinished is ever drawn.
     */
    view: sitePageDto,
    /** What is missing in the working copy. Not empty: `view` is the newest version. */
    issues: z.array(draftIssueDto),
  }),
  permission: 'site:edit',
  effect: 'read',
  async handler(ctx, input) {
    const page = await queries.site.findPage(ctx.tx, input.pageId);
    if (page === undefined) throw new CommandError('not_found', 'page');
    const draft = await queries.pageDrafts.findPageDraft(ctx.tx, page.id);
    const finished =
      draft === undefined ? undefined : finishDraft(draftDocumentSchema.parse(draft.document));
    if (finished?.ok === true) {
      return { view: await draftView(ctx, page, finished.document), issues: [] };
    }
    const latest = await queries.site.latestPageVersion(ctx.tx, page.id);
    if (latest === undefined) throw new CommandError('not_found', 'version');
    return {
      view: await draftView(ctx, page, toDocument(latest)),
      issues: finished?.issues ?? [],
    };
  },
});

const versionLineDto = z.strictObject({
  version: z.int(),
  title: z.string(),
  createdAt: z.iso.datetime(),
  /** Who cut it, as far as the person asking needs to know. Nobody's name or address. */
  by: z.enum(['you', 'colleague', 'assistant', 'system']),
  /** Whether this version is the one the public sees. */
  live: z.boolean(),
});
export type VersionLineDto = z.infer<typeof versionLineDto>;

export const pageVersions = defineCommand({
  name: 'page.versions',
  summary: 'List the versions of a page, newest first: its history.',
  input: z.strictObject({ pageId: z.uuid() }),
  output: z.strictObject({ versions: z.array(versionLineDto) }),
  permission: 'site:read',
  effect: 'read',
  async handler(ctx, input) {
    const page = await queries.site.findPage(ctx.tx, input.pageId);
    if (page === undefined) throw new CommandError('not_found', 'page');
    const me = actorId(ctx.actor);
    const by = (type: string, id: string): VersionLineDto['by'] => {
      if (type === 'user') return id === me ? 'you' : 'colleague';
      return type === 'system' ? 'system' : 'assistant';
    };
    const versions = await queries.site.listPageVersions(ctx.tx, page.id);
    return {
      versions: versions.map((version) => ({
        version: version.version,
        title: version.title,
        createdAt: version.createdAt.toISOString(),
        by: by(version.createdByType, version.createdById),
        live: version.id === page.publishedVersionId,
      })),
    };
  },
});
