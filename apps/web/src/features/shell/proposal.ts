'use client';

/**
 * What a screen needs to show a stored proposal and to carry it through to a
 * decision: the two steps of every action that needs approval (ADR 0020).
 */

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { FormState } from './form-state.ts';
import { approveProposalAction, dismissProposalAction } from './proposal-actions.ts';

/** A stored proposal as a screen sees it: its id and its labelled facts. */
export interface ProposalToConfirm {
  id: string;
  facts: Record<string, string>;
}

/** What an action that proposes answers with: the proposal, or why there is none. */
export interface ProposalState extends FormState {
  proposal?: ProposalToConfirm;
}

export interface ProposalFlow {
  /** The proposal waiting for a decision, if any. */
  proposal: ProposalToConfirm | undefined;
  pending: boolean;
  /** Why the last step failed, as a code under `shell.errors`. */
  errorCode: string | undefined;
  /** Step one: ask for the action. Nothing happens yet; a preview comes back. */
  propose(run: () => Promise<ProposalState>): void;
  /** Step two: the person approves exactly what the preview showed. */
  approve(onDone: (facts: Record<string, string>) => void): void;
  /** The person closes the preview. Nothing happens. */
  dismiss(onDone?: () => void): void;
}

/**
 * The two steps of every action that needs approval (ADR 0020), for a client
 * component: propose, then approve or dismiss. The component supplies the
 * words; this keeps the state and talks to the server.
 */
export function useProposal(slug: string): ProposalFlow {
  const router = useRouter();
  const [proposal, setProposal] = useState<ProposalToConfirm>();
  const [errorCode, setErrorCode] = useState<string>();
  const [pending, startTransition] = useTransition();

  return {
    proposal,
    pending,
    errorCode,
    propose(run) {
      startTransition(async () => {
        const next = await run();
        setErrorCode(next.status === 'error' ? (next.code ?? 'unexpected') : undefined);
        setProposal(next.proposal);
      });
    },
    approve(onDone) {
      if (proposal === undefined) return;
      startTransition(async () => {
        const result = await approveProposalAction(slug, proposal.id);
        if (result.status === 'error') {
          setErrorCode(result.code ?? 'unexpected');
          return;
        }
        setErrorCode(undefined);
        setProposal(undefined);
        onDone(proposal.facts);
        router.refresh();
      });
    },
    dismiss(onDone) {
      if (proposal === undefined) return;
      const { id } = proposal;
      setProposal(undefined);
      setErrorCode(undefined);
      startTransition(async () => {
        await dismissProposalAction(slug, id);
        onDone?.();
      });
    },
  };
}
