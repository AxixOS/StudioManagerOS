'use server';

import { commands, type AssetDto, type PageDraftDto, type VersionLineDto } from '@studio/core';
import { isCommandError } from '@studio/core/kernel';
import type { DraftDocument, PageDocument } from '@studio/core/site';
import { revalidatePath } from 'next/cache';
import type { FormState } from '@/features/shell/form-state.ts';
import { failure } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { currentPerson, requireMember } from '@/server/session.ts';
import { usablePictures } from './load.ts';

/**
 * What the page editor asks of the server. Nothing here is public: typing goes
 * into the page's working copy, and a version that is cut still waits for the
 * approved step that publishes it (ADR 0037, ADR 0020).
 */

export type AutosaveAnswer =
  { ok: true; revision: number } | { ok: false; trouble: 'conflict' | 'refused'; code: string };

/** The editor's save: what was typed, finished or not, into the page's working copy. */
export async function autosaveAction(
  slug: string,
  pageId: string,
  baseRevision: number,
  document: DraftDocument,
): Promise<AutosaveAnswer> {
  // Somebody whose session ended is told so. Being sent to the sign-in page from
  // here would take the editor away, and with it what they typed since the last save.
  if ((await currentPerson()) === null)
    return { ok: false, trouble: 'refused', code: 'signed_out' };
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(
      commands.page.autosave,
      { pageId, baseRevision, document },
      actor,
    );
    if (result.status !== 'done') return { ok: false, trouble: 'refused', code: 'unexpected' };
    return { ok: true, revision: result.output.revision };
  } catch (error) {
    if (!isCommandError(error)) throw error;
    const code = error.reason ?? error.code;
    return { ok: false, trouble: code === 'stale_draft' ? 'conflict' : 'refused', code };
  }
}

export interface OpenedState extends FormState {
  page?: PageDraftDto;
}

/** The page as the server holds it now: for taking the other side of a conflict, and after throwing changes away. */
export async function openDraftAction(slug: string, pageId: string): Promise<OpenedState> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.page.draft, { pageId }, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    return { status: 'done', page: result.output };
  } catch (error) {
    return failure(error);
  }
}

export interface CutState extends FormState {
  version?: number;
}

/** Cuts a version from the finished page. The working copy it was cut from is gone afterwards. */
export async function cutVersionAction(
  slug: string,
  page: { pageId: string; baseVersion: number; draftRevision: number },
  document: PageDocument,
): Promise<CutState> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(
      commands.page.saveDraft,
      {
        pageId: page.pageId,
        baseVersion: page.baseVersion,
        ...(page.draftRevision === 0 ? {} : { draftRevision: page.draftRevision }),
        document,
      },
      actor,
    );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(`/studio/${slug}/setup/website`);
    return { status: 'done', version: result.output.version };
  } catch (error) {
    return failure(error);
  }
}

/** Throws the page's working copy away. */
export async function discardDraftAction(
  slug: string,
  pageId: string,
  revision: number,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.page.discardDraft, { pageId, revision }, actor);
    revalidatePath(`/studio/${slug}/setup/website`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

export interface HistoryState extends FormState {
  versions?: VersionLineDto[];
}

export async function versionsAction(slug: string, pageId: string): Promise<HistoryState> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.page.versions, { pageId }, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    return { status: 'done', versions: result.output.versions };
  } catch (error) {
    return failure(error);
  }
}

export interface VersionState extends FormState {
  document?: PageDocument;
}

/** One version's content, to put it back into the editor. */
export async function versionAction(
  slug: string,
  pageId: string,
  version: number,
): Promise<VersionState> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.page.get, { pageId, version }, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    return { status: 'done', document: result.output.document };
  } catch (error) {
    return failure(error);
  }
}

export interface PicturesState extends FormState {
  pictures?: AssetDto[];
}

/** The photographs a page can show: ready, described, and still in the library. */
export async function picturesAction(slug: string): Promise<PicturesState> {
  const { actor } = await requireMember(slug);
  try {
    return { status: 'done', pictures: await usablePictures(actor) };
  } catch (error) {
    return failure(error);
  }
}
