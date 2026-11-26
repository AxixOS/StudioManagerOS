'use server';

import { commands } from '@studio/core';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState as toPreview } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

/**
 * Everything on this screen changes what the public sees, so every action here
 * only asks: the command layer stores a proposal and answers with its preview,
 * and nothing is public until a person approves it (ADR 0020).
 */

/** Asks to make one version of a page the one the public sees. */
export async function proposePublishAction(
  slug: string,
  pageId: string,
  version: number,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toPreview(await getKernel().run(commands.page.publish, { pageId, version }, actor));
  } catch (error) {
    return failure(error);
  }
}

/** Asks to take a page off the public site. */
export async function proposeUnpublishAction(slug: string, pageId: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toPreview(await getKernel().run(commands.page.unpublish, { pageId }, actor));
  } catch (error) {
    return failure(error);
  }
}

/** Asks to change the layout and the colours of the live site. */
export async function proposeLookAction(
  slug: string,
  layout: string,
  palette: string,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    // The two keys arrive as text from the browser; the command checks them against the looks that exist.
    const look = { layout, palette } as never;
    return toPreview(await getKernel().run(commands.site.setLook, look, actor));
  } catch (error) {
    return failure(error);
  }
}

/** Asks to let AI assistants find the site's sessions and times, or to stop them (ADR 0057). */
export async function proposeAssistantsAction(
  slug: string,
  answers: boolean,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toPreview(await getKernel().run(commands.site.setAssistants, { answers }, actor));
  } catch (error) {
    return failure(error);
  }
}
