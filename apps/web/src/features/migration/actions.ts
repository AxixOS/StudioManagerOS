'use server';

import { commands } from '@studio/core';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

/** Asks the jobs app to count what the old system and the content pack hold (ADR 0062). */
export async function surveyAction(slug: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.migration.survey, {}, actor);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

/** Asks to import what was counted. Nothing is written until a person approves it. */
export async function proposeImportAction(slug: string, runId: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.migration.import, { runId }, actor));
  } catch (error) {
    return failure(error);
  }
}
