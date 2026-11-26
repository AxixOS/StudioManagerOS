'use server';

import { commands } from '@studio/core';
import { planUpload, type UploadPlan } from '@studio/storage';
import { revalidatePath } from 'next/cache';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';
import { getStorage } from '@/server/storage.ts';

const library = (slug: string): string => `/studio/${slug}/setup/website/photographs`;

export interface BegunUpload extends FormState {
  assetId?: string;
  /** Where the browser sends the file: one signed address, or one per part. */
  plan?: UploadPlan;
}

/**
 * Step one of an upload. The command records the file and says where it will
 * lie; this turns that into addresses only this browser can use, for this one
 * file. The file itself never passes through here.
 */
export async function beginUploadAction(
  slug: string,
  file: { fileName: string; contentType: string; byteSize: number },
): Promise<BegunUpload> {
  const { actor } = await requireMember(slug);
  try {
    // What the browser says about its file arrives as it is; the command decides what is allowed.
    const begun = await getKernel().run(commands.asset.beginUpload, file as never, actor);
    if (begun.status !== 'done') return { status: 'error', code: 'unexpected' };
    const { assetId, ...upload } = begun.output;
    const plan = await planUpload(getStorage(), { bucket: 'originals', ...upload });
    return { status: 'done', assetId, plan };
  } catch (error) {
    return failure(error);
  }
}

/** Step two: the browser says the file is in storage, and the image job is told. */
export async function completeUploadAction(
  slug: string,
  assetId: string,
  multipart: { uploadId: string; parts: { number: number; etag: string }[] } | null,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.asset.completeUpload, { assetId, multipart }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(library(slug));
  return { status: 'done' };
}

/** Says in words what a photograph shows. An empty text takes the words away again. */
export async function describeAction(
  slug: string,
  assetId: string,
  alt: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(
      commands.asset.describe,
      { assetId, alt: alt.trim() === '' ? null : alt },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath(library(slug));
  return { status: 'done' };
}

export interface RemoveState extends FormState {
  /** The pages that show the photograph, when that is why it cannot be removed. */
  uses?: { path: string; title: string; live: boolean }[];
}

/** Takes a photograph out of the library. It can be put back. */
export async function removeAction(slug: string, assetId: string): Promise<RemoveState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.asset.remove, { assetId }, actor);
  } catch (error) {
    const refused = failure(error);
    if (refused.code !== 'in_use') return refused;
    // Say where it is shown, so the person knows what to change first.
    const found = await getKernel().run(commands.asset.get, { assetId }, actor);
    return { ...refused, uses: found.status === 'done' ? found.output.uses : [] };
  }
  revalidatePath(library(slug));
  return { status: 'done' };
}

/** The Undo of a removal. */
export async function restoreAction(slug: string, assetId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.asset.restore, { assetId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(library(slug));
  return { status: 'done' };
}

/**
 * Asks to erase a removed photograph for good, now. Nothing is erased here:
 * the command layer stores a proposal, and the person approves what it shows.
 */
export async function proposeEraseAction(slug: string, assetId: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.asset.erase, { assetId }, actor));
  } catch (error) {
    return failure(error);
  }
}

export interface AddedState extends FormState {
  added?: number;
  /** Whether they joined what somebody is typing into the page, instead of becoming a new draft version. */
  inEditor?: boolean;
}

/**
 * Adds photographs to a gallery on a page: as a new draft version, or into the
 * page's working copy if somebody is editing it. Nothing changes for the public:
 * publishing is its own, approved step.
 */
export async function addToGalleryAction(
  slug: string,
  gallery: { pageId: string; blockId: string; baseVersion: number },
  assetIds: string[],
): Promise<AddedState> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(
      commands.page.addPictures,
      { ...gallery, assetIds },
      actor,
    );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(library(slug));
    revalidatePath(`/studio/${slug}/setup/website`);
    return { status: 'done', added: result.output.added, inEditor: result.output.draft };
  } catch (error) {
    return failure(error);
  }
}
