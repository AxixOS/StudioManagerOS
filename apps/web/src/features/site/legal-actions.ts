'use server';

import { commands } from '@studio/core';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

/** The form's fields as typed: empty optional ones become `null` for the command. */
export interface LegalForm {
  businessName: string;
  representative: string;
  street: string;
  postcode: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  vatId: string;
  registerNumber: string;
  registerCourt: string;
  gisaNumber: string;
  trade: string;
  tradeAuthority: string;
  chamber: string;
  editorialLine: string;
  analyticsId: string;
}

const OPTIONAL = [
  'phone',
  'vatId',
  'registerNumber',
  'registerCourt',
  'gisaNumber',
  'chamber',
] as const;

/**
 * Asks to change what the site says about who runs it, and its analytics ID.
 * Nothing changes on the site until a person approves it.
 */
export async function proposeLegalAction(slug: string, form: LegalForm): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  const { analyticsId, ...fields } = form;
  const profile: Record<string, string | null> = { ...fields };
  for (const key of OPTIONAL) {
    const value = fields[key].trim();
    profile[key] = value === '' ? null : value;
  }
  try {
    return toProposalState(
      await getKernel().run(
        commands.site.setLegal,
        // The command checks every field: what arrives from the browser is only text.
        { profile, analyticsId: analyticsId.trim() === '' ? null : analyticsId.trim() } as never,
        actor,
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
