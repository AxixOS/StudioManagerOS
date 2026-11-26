'use server';

import { commands, type WritingDraftDto } from '@studio/core';
import type { Applied, WritingKind } from '@studio/core/writing';
import type { FormState } from '@/features/shell/form-state.ts';
import { failure } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

/**
 * What the writing panel asks of the server (ADR 0061). Asking for a draft is
 * a command a job answers; nothing here changes a page. Applying happens in
 * the editor, through the page's working copy, and is only recorded here.
 */

export interface DraftState extends FormState {
  draft?: WritingDraftDto;
}

export interface DraftsState extends FormState {
  drafts?: WritingDraftDto[];
}

async function asDraft(
  work: () => Promise<{ status: string; output?: unknown }>,
): Promise<DraftState> {
  try {
    const result = await work();
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    return { status: 'done', draft: result.output as WritingDraftDto };
  } catch (error) {
    return failure(error);
  }
}

export async function requestWritingAction(
  slug: string,
  request: {
    pageId: string;
    kind: WritingKind;
    brief?: string;
    sourcePageId?: string;
    after?: number;
  },
): Promise<DraftState> {
  const { actor } = await requireMember(slug);
  return asDraft(() => getKernel().run(commands.writing.request, request, actor));
}

export async function writeAgainAction(slug: string, draftId: string): Promise<DraftState> {
  const { actor } = await requireMember(slug);
  return asDraft(() => getKernel().run(commands.writing.again, { draftId }, actor));
}

export async function draftsAction(slug: string, pageId: string): Promise<DraftsState> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.writing.drafts, { pageId }, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    return { status: 'done', drafts: result.output.drafts };
  } catch (error) {
    return failure(error);
  }
}

export async function markAppliedAction(
  slug: string,
  draftId: string,
  version: number,
  applied: Applied,
): Promise<DraftState> {
  const { actor } = await requireMember(slug);
  return asDraft(() =>
    getKernel().run(commands.writing.markApplied, { draftId, version, applied }, actor),
  );
}

export async function markUndoneAction(slug: string, draftId: string): Promise<DraftState> {
  const { actor } = await requireMember(slug);
  return asDraft(() => getKernel().run(commands.writing.markUndone, { draftId }, actor));
}
