import type { CommandResult } from '@studio/core/kernel';
import type { ProposalState } from '@/features/shell/proposal.ts';

/**
 * What a screen gets back from an action that only asks (ADR 0020): the stored
 * proposal's id and its facts by name. A command that ran straight away where a
 * proposal was expected is a bug, and is reported as one.
 */
export function toProposalState(result: CommandResult<unknown>): ProposalState {
  if (result.status !== 'proposed') return { status: 'error', code: 'unexpected' };
  const { id, preview } = result.proposal;
  return {
    status: 'done',
    proposal: {
      id,
      facts: Object.fromEntries(preview.facts.map((fact) => [fact.key, fact.value])),
    },
  };
}
