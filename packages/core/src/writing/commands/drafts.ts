/**
 * AI drafts for a page, as a site editor asks for them (ADR 0061). Asking is
 * a write that a job answers; applying happens in the editor, through the
 * page's working copy, and is only recorded here so that Undo works after a
 * reload. Nothing here changes a page.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, type CommandContext } from '../../kernel/index.ts';
import { monthStart } from '../../assistant/domain/limits.ts';
import { ASSISTANT_MONTHLY_MICRO_USD } from '../../assistant/domain/limits.ts';
import { MAX_BLOCKS } from '../../site/domain/document.ts';
import { canonical, type Applied } from '../domain/apply.ts';
import {
  briefSchema,
  writingKindSchema,
  writtenSchema,
  WRITTEN_FIELDS,
} from '../domain/schemas.ts';

/** How many versions one studio may ask for in an hour. */
export const WRITING_PER_HOUR = 30;

/** How many of a page's drafts the editor lists. */
export const DRAFTS_LISTED = 10;

const HOUR = 60 * 60 * 1000;

const appliedSchema = z.strictObject({
  blocks: z
    .array(z.strictObject({ id: z.string().min(1).max(80), block: z.record(z.string(), z.json()) }))
    .max(40),
  fields: z.partialRecord(z.enum(WRITTEN_FIELDS), z.string().max(200)),
});

const versionDto = z.strictObject({
  id: z.uuid(),
  number: z.int(),
  status: z.enum(['writing', 'ready', 'failed']),
  failure: z.string().nullable(),
  problems: z.array(z.string()),
  written: writtenSchema.nullable(),
  createdAt: z.iso.datetime(),
});

export const writingDraftDto = z.strictObject({
  id: z.uuid(),
  kind: writingKindSchema,
  brief: z.string().nullable(),
  sourcePageId: z.uuid().nullable(),
  after: z.int().nullable(),
  createdAt: z.iso.datetime(),
  appliedVersion: z.int().nullable(),
  applied: appliedSchema.nullable(),
  undone: z.boolean(),
  /** Newest first. */
  versions: z.array(versionDto),
});
export type WritingDraftDto = z.infer<typeof writingDraftDto>;

/** Refuses a new version while the allowance is spent or the hour's versions are used up. */
async function assertMayWrite(ctx: CommandContext): Promise<void> {
  const spent = await queries.ai.spentOnAllowanceSince(ctx.tx, monthStart(ctx.now));
  if (spent >= ASSISTANT_MONTHLY_MICRO_USD) throw new CommandError('conflict', 'allowance_used');
  const recent = await queries.writing.versionsSince(ctx.tx, new Date(ctx.now.getTime() - HOUR));
  if (recent >= WRITING_PER_HOUR) throw new CommandError('conflict', 'too_many_drafts');
}

async function draftView(tx: StudioTx, draftId: string): Promise<WritingDraftDto> {
  const draft = await queries.writing.findDraft(tx, draftId);
  if (draft === undefined) throw new CommandError('not_found', 'draft');
  const [view] = await viewsOf(tx, [draft]);
  if (view === undefined) throw new CommandError('not_found', 'draft');
  return view;
}

async function viewsOf(
  tx: StudioTx,
  drafts: readonly queries.writing.WritingDraft[],
): Promise<WritingDraftDto[]> {
  const versions = await queries.writing.versionsOf(
    tx,
    drafts.map((draft) => draft.id),
  );
  return drafts.map((draft) => ({
    id: draft.id,
    kind: draft.kind,
    brief: draft.brief,
    sourcePageId: draft.sourcePageId,
    after: draft.after,
    createdAt: draft.createdAt.toISOString(),
    appliedVersion: draft.appliedVersion,
    applied: draft.applied === null ? null : appliedSchema.parse(draft.applied),
    undone: draft.undoneAt !== null,
    versions: versions
      .filter((version) => version.draftId === draft.id)
      .map((version) => ({
        id: version.id,
        number: version.number,
        status: version.status,
        failure: version.failure,
        problems: version.problems,
        written: version.written === null ? null : writtenSchema.parse(version.written),
        createdAt: version.createdAt.toISOString(),
      })),
  }));
}

export const writingRequest = defineCommand({
  name: 'writing.request',
  summary:
    'Ask for an AI draft for a page: a section, a landing page, a blog post, or a translation of another page. A job writes it; the page does not change.',
  input: z.strictObject({
    pageId: z.uuid(),
    kind: writingKindSchema,
    /** What to write about, in the person's words. Every kind but a translation has one. */
    brief: briefSchema.optional(),
    /** The page a translation is made from, in the site's other language. */
    sourcePageId: z.uuid().optional(),
    /** For a section: how many of the page's blocks it goes after. Left out: at the end. */
    after: z.int().min(0).max(MAX_BLOCKS).optional(),
  }),
  output: writingDraftDto,
  permission: 'site:edit',
  effect: 'write',
  // The words of a brief stay with the draft; the audit names the draft.
  redact: (input) => ({ pageId: input.pageId, kind: input.kind }),
  async handler(ctx, input) {
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'a_person_asks');
    const page = await queries.site.findPage(ctx.tx, input.pageId);
    if (page === undefined) throw new CommandError('not_found', 'page');
    const translation = input.kind === 'translation';
    if (translation && input.sourcePageId === undefined) {
      throw new CommandError('invalid_input', 'source_missing');
    }
    if (!translation && input.brief === undefined) {
      throw new CommandError('invalid_input', 'brief_missing');
    }
    if (translation) {
      const source = await queries.site.findPage(ctx.tx, input.sourcePageId ?? '');
      if (source === undefined) throw new CommandError('not_found', 'source_page');
      if (source.locale === page.locale) throw new CommandError('conflict', 'same_language');
    }
    await assertMayWrite(ctx);
    const draft = await queries.writing.insertDraft(ctx.tx, {
      studioId: ctx.studioId,
      pageId: page.id,
      kind: input.kind,
      brief: translation ? null : (input.brief ?? null),
      sourcePageId: translation ? (input.sourcePageId ?? null) : null,
      after: input.kind === 'section' ? (input.after ?? null) : null,
      requestedBy: ctx.actor.userId,
    });
    const version = await queries.writing.insertNextVersion(ctx.tx, ctx.studioId, draft.id);
    await ctx.emit('writing/requested', { studioId: ctx.studioId, versionId: version.id });
    ctx.entity('writing-draft', draft.id);
    return draftView(ctx.tx, draft.id);
  },
});

export const writingAgain = defineCommand({
  name: 'writing.again',
  summary: 'Ask for another version of an AI draft. Every version is kept.',
  input: z.strictObject({ draftId: z.uuid() }),
  output: writingDraftDto,
  permission: 'site:edit',
  effect: 'write',
  async handler(ctx, { draftId }) {
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'a_person_asks');
    const draft = await queries.writing.findDraft(ctx.tx, draftId);
    if (draft === undefined) throw new CommandError('not_found', 'draft');
    const versions = await queries.writing.versionsOf(ctx.tx, [draft.id]);
    if (versions.some((version) => version.status === 'writing')) {
      throw new CommandError('conflict', 'still_writing');
    }
    await assertMayWrite(ctx);
    const version = await queries.writing.insertNextVersion(ctx.tx, ctx.studioId, draft.id);
    await ctx.emit('writing/requested', { studioId: ctx.studioId, versionId: version.id });
    ctx.entity('writing-draft', draft.id);
    return draftView(ctx.tx, draft.id);
  },
});

export const writingDrafts = defineCommand({
  name: 'writing.drafts',
  summary: 'Read the AI drafts of a page, newest first, with every version of each.',
  input: z.strictObject({ pageId: z.uuid() }),
  output: z.strictObject({ drafts: z.array(writingDraftDto) }),
  permission: 'site:edit',
  effect: 'read',
  async handler(ctx, { pageId }) {
    const drafts = await queries.writing.draftsOfPage(ctx.tx, pageId, DRAFTS_LISTED);
    return { drafts: await viewsOf(ctx.tx, drafts) };
  },
});

/**
 * The editor added a version's blocks to the page. What is recorded must be
 * the version's own: a block that is not one of its blocks is refused, so the
 * record cannot be made to name something else.
 */
export const writingMarkApplied = defineCommand({
  name: 'writing.mark-applied',
  summary: 'Record that a version of an AI draft was applied to its page, and what it added.',
  input: z.strictObject({ draftId: z.uuid(), version: z.int().min(1), applied: appliedSchema }),
  output: writingDraftDto,
  permission: 'site:edit',
  effect: 'write',
  redact: (input) => ({ draftId: input.draftId, version: input.version }),
  async handler(ctx, input) {
    const draft = await queries.writing.findDraft(ctx.tx, input.draftId);
    if (draft === undefined) throw new CommandError('not_found', 'draft');
    const version = (await queries.writing.versionsOf(ctx.tx, [draft.id])).find(
      (row) => row.number === input.version,
    );
    if (version?.status !== 'ready') throw new CommandError('conflict', 'version_not_ready');
    const written = writtenSchema.parse(version.written);
    const own = new Set(written.blocks.map((block) => canonical(block)));
    const applied: Applied = input.applied;
    if (applied.blocks.some(({ block }) => !own.has(canonical(block)))) {
      throw new CommandError('invalid_input', 'not_this_version');
    }
    for (const [field, value] of Object.entries(applied.fields)) {
      if (written.fields[field as keyof typeof written.fields] !== value) {
        throw new CommandError('invalid_input', 'not_this_version');
      }
    }
    await queries.writing.markApplied(ctx.tx, draft.id, version.number, applied, ctx.now);
    ctx.entity('writing-draft', draft.id);
    return draftView(ctx.tx, draft.id);
  },
});

export const writingMarkUndone = defineCommand({
  name: 'writing.mark-undone',
  summary: 'Record that what an AI draft added to its page was taken back.',
  input: z.strictObject({ draftId: z.uuid() }),
  output: writingDraftDto,
  permission: 'site:edit',
  effect: 'write',
  async handler(ctx, { draftId }) {
    const draft = await queries.writing.findDraft(ctx.tx, draftId);
    if (draft === undefined) throw new CommandError('not_found', 'draft');
    if (draft.appliedAt === null) throw new CommandError('conflict', 'not_applied');
    await queries.writing.markUndone(ctx.tx, draft.id, ctx.now);
    ctx.entity('writing-draft', draft.id);
    return draftView(ctx.tx, draft.id);
  },
});
