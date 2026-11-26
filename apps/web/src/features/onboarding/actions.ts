'use server';

import { getEnv } from '@studio/config/env';
import { commands } from '@studio/core';
import { siteOrigin } from '@studio/core/site';
import { revalidatePath } from 'next/cache';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { PREVIEW_PARAM } from '@/features/site/preview.ts';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

/**
 * The studio gives the address of its current website. Nothing is fetched
 * here: the command records the attempt, and the job system reads the site.
 */
export async function startReadingAction(
  slug: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(
      commands.onboarding.start,
      { url: text(form, 'url') },
      actor,
    );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
  } catch (error) {
    return failure(error);
  }
  revalidatePath(`/studio/${slug}/setup/website/import`);
  return { status: 'done' };
}

export interface PreviewLinkState extends FormState {
  /** Where the drafts can be looked at, and until when. The secret in it is shown this once. */
  link?: { url: string; expiresAt: string };
}

/** Makes a link that shows the site's drafts on the studio's own host for a week. */
export async function previewLinkAction(slug: string): Promise<PreviewLinkState> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.site.previewLink, {}, actor);
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    const { host, token, expiresAt } = result.output;
    return {
      status: 'done',
      link: {
        url: `${siteOrigin(getEnv().APP_URL, host)}/?${PREVIEW_PARAM}=${token}`,
        expiresAt,
      },
    };
  } catch (error) {
    return failure(error);
  }
}

/** Asks to make every waiting page live. Nothing is public until the person approves what it shows. */
export async function proposePublishSiteAction(slug: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.site.publish, {}, actor));
  } catch (error) {
    return failure(error);
  }
}
