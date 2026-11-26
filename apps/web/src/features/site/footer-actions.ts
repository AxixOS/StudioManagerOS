'use server';

import { commands } from '@studio/core';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

/**
 * Asks to change what the foot of every page says in one language (ADR 0062).
 * Nothing changes on the site until a person approves it.
 */
export async function proposeFooterAction(
  slug: string,
  locale: string,
  footer: unknown,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(
      // The command checks the language and the text: what arrives from the browser is only data.
      await getKernel().run(commands.site.setFooter, { locale, footer } as never, actor),
    );
  } catch (error) {
    return failure(error);
  }
}
