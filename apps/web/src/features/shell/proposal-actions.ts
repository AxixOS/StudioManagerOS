'use server';

import { revalidatePath } from 'next/cache';
import { failure, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

/**
 * A person approved what they were shown. This is the only place a proposal
 * can be approved from, and it is not a command: no assistant, MCP client or
 * job can reach it (non-negotiable 13). Every feature's confirmation uses it.
 */
export async function approveProposalAction(slug: string, proposalId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().approve(proposalId, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(`/studio/${slug}`, 'layout');
  return { status: 'done' };
}

/** The person closed the preview without approving. */
export async function dismissProposalAction(slug: string, proposalId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().dismiss(proposalId, actor);
  } catch (error) {
    return failure(error);
  }
  return { status: 'done' };
}
