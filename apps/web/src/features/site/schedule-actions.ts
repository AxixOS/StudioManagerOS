'use server';

import { commands } from '@studio/core';
import { revalidatePath } from 'next/cache';
import type { FormState } from '@/features/shell/form-state.ts';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

/**
 * Asks to publish one version of a page at a later moment, typed on the
 * studio's clock (ADR 0042). Nothing is planned until a person approves it.
 */
export async function proposeScheduleAction(
  slug: string,
  pageId: string,
  version: number,
  at: string,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(
      await getKernel().run(commands.page.schedulePublish, { pageId, version, at }, actor),
    );
  } catch (error) {
    const refused = failure(error);
    // What is wrong with the moment is the one thing the form can say more precisely.
    const moment = refused.fields?.at;
    return moment === undefined ? refused : { status: 'error', code: moment };
  }
}

/** Calls off a planned publication. Nothing goes live, so nobody has to approve it. */
export async function cancelScheduleAction(slug: string, pageId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.page.cancelSchedule, { pageId }, actor);
    revalidatePath(`/studio/${slug}/setup/website`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}
