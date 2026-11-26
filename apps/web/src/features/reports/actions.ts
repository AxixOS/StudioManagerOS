'use server';

import { commands } from '@studio/core';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

/** Asks to write out all of the studio's data (ADR 0060): the owner approves, a job writes it. */
export async function proposeStudioExportAction(slug: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.studio.export, {}, actor));
  } catch (error) {
    return failure(error);
  }
}

/** Asks to erase a client on their request (ADR 0060): the owner approves what the preview names. */
export async function proposeClientEraseAction(
  slug: string,
  clientId: string,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.client.erase, { clientId }, actor));
  } catch (error) {
    return failure(error);
  }
}
