'use server';

import { commands } from '@studio/core';
import { planUpload } from '@studio/storage';
import { revalidatePath } from 'next/cache';
import type { BegunUpload } from '@/features/media/actions.ts';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';
import { getStorage } from '@/server/storage.ts';

const list = (slug: string): string => `/studio/${slug}/galleries`;
const one = (slug: string, galleryId: string): string => `${list(slug)}/${galleryId}`;

export interface CreatedGallery extends FormState {
  galleryId?: string;
}

/** Makes an empty gallery for a client (ADR 0054). */
export async function createGalleryAction(slug: string, form: FormData): Promise<CreatedGallery> {
  const { actor } = await requireMember(slug);
  try {
    const made = await getKernel().run(
      commands.gallery.create,
      { clientId: text(form, 'clientId'), title: text(form, 'title') },
      actor,
    );
    if (made.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(list(slug));
    return { status: 'done', galleryId: made.output.galleryId };
  } catch (error) {
    return failure(error);
  }
}

/** The gallery's title and settings, as the form has them. */
export async function updateGalleryAction(
  slug: string,
  galleryId: string,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const max = text(form, 'selectionMax');
  const lastDay = text(form, 'openUntil');
  const watermark = form.get('watermark') === 'on';
  try {
    await getKernel().run(
      commands.gallery.update,
      {
        galleryId,
        title: text(form, 'title'),
        watermark,
        // A watermarked gallery has no downloads: the form greys the choice out, the command insists.
        downloads: watermark ? 'none' : (text(form, 'downloads') as 'original'),
        selecting: form.get('selecting') === 'on',
        selectionMax: max === '' ? null : Number(max),
        openUntil: lastDay === '' ? null : lastDay,
      },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath(one(slug, galleryId));
  return { status: 'done' };
}

/**
 * Step one of a photograph's upload into a gallery. As for the library, the
 * command records the file and this signs the addresses for this one file;
 * the browser then sends it and completes it through the library's step two.
 */
export async function beginGalleryUploadAction(
  galleryId: string,
  slug: string,
  file: { fileName: string; contentType: string; byteSize: number },
): Promise<BegunUpload> {
  const { actor } = await requireMember(slug);
  try {
    // What the browser says about its file arrives as it is; the command decides what is allowed.
    const begun = await getKernel().run(
      commands.gallery.beginUpload,
      { ...(file as never as object), galleryId } as never,
      actor,
    );
    if (begun.status !== 'done') return { status: 'error', code: 'unexpected' };
    const { assetId, ...upload } = begun.output;
    const plan = await planUpload(getStorage(), { bucket: 'originals', ...upload });
    return { status: 'done', assetId, plan };
  } catch (error) {
    return failure(error);
  }
}

/** Takes a photograph out of the gallery. Like the library's, it can be put back for a week. */
export async function removePhotoAction(
  slug: string,
  galleryId: string,
  assetId: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.asset.remove, { assetId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(one(slug, galleryId));
  return { status: 'done' };
}

export async function restorePhotoAction(
  slug: string,
  galleryId: string,
  assetId: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.asset.restore, { assetId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(one(slug, galleryId));
  return { status: 'done' };
}

/** Lets somebody else look: they are emailed with the gallery's next send. */
export async function addGuestAction(
  slug: string,
  galleryId: string,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(
      commands.gallery.addGuest,
      { galleryId, email: text(form, 'email') },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath(one(slug, galleryId));
  return { status: 'done' };
}

export async function removeViewerAction(
  slug: string,
  galleryId: string,
  viewerId: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.gallery.removeViewer, { galleryId, viewerId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(one(slug, galleryId));
  return { status: 'done' };
}

/** Lets a viewer change their selection and send it again. */
export async function reopenSelectionAction(
  slug: string,
  galleryId: string,
  viewerId: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.gallery.reopenSelection, { galleryId, viewerId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(one(slug, galleryId));
  return { status: 'done' };
}

/** Asks to email the gallery: a person approves who it goes to and until when it is open. */
export async function proposeGallerySendAction(
  slug: string,
  galleryId: string,
  locale: 'de' | 'en',
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(
      await getKernel().run(commands.gallery.send, { galleryId, locale }, actor),
    );
  } catch (error) {
    return failure(error);
  }
}
