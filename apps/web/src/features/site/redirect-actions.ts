'use server';

import { commands } from '@studio/core';
import {
  MAX_REDIRECTS_AT_ONCE,
  oldAddressFrom,
  pagePathFromTyped,
  readRedirectLines,
} from '@studio/core/site';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState as toPreview } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

/**
 * Everything on the redirects screen changes what a visitor is answered, so
 * every action here only asks: a proposal is stored, its preview comes back,
 * and nothing leads anywhere new until a person approves it (ADR 0038).
 */

/** Asks to make one old address lead to a page. */
export async function proposeRedirectAction(
  slug: string,
  typed: { from: string; to: string },
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  // What a person types: `galerie.html`, a whole old address, `Preise/`. The command takes the one spelling.
  const from = oldAddressFrom(typed.from);
  const to = pagePathFromTyped(typed.to);
  if (from === undefined || to === undefined) {
    return {
      status: 'error',
      code: 'invalid_input',
      fields: {
        ...(from === undefined ? { from: 'from_invalid' } : {}),
        ...(to === undefined ? { to: 'to_invalid' } : {}),
      },
    };
  }
  try {
    return toPreview(await getKernel().run(commands.redirect.add, { from, to }, actor));
  } catch (error) {
    return failure(error);
  }
}

/** Asks to take a redirect away. */
export async function proposeRemoveRedirectAction(
  slug: string,
  redirectId: string,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toPreview(await getKernel().run(commands.redirect.remove, { redirectId }, actor));
  } catch (error) {
    return failure(error);
  }
}

export interface ImportState extends ProposalState {
  /** The lines of the pasted list that stand in the way, by their number, each with a code. */
  lines?: { line: number; code: string }[];
}

/**
 * Asks to bring over a pasted list of old addresses, as one proposal. A line
 * that cannot be read, or that leads where no page is public, is named by its
 * number, and nothing is proposed until the list is clean.
 */
export async function proposeImportAction(slug: string, pasted: string): Promise<ImportState> {
  const { actor } = await requireMember(slug);
  const { lines, unreadable } = readRedirectLines(pasted.slice(0, 200_000));
  if (unreadable.length > 0) return { status: 'error', code: 'lines_refused', lines: unreadable };
  if (lines.length === 0) return { status: 'error', code: 'nothing_to_redirect' };
  if (lines.length > MAX_REDIRECTS_AT_ONCE) return { status: 'error', code: 'too_many_redirects' };
  try {
    return toPreview(
      await getKernel().run(
        commands.redirect.import,
        { lines: lines.map(({ from, to }) => ({ from, to })) },
        actor,
      ),
    );
  } catch (error) {
    const refused = failure(error);
    // The command counts the pairs it was given; the person counts the lines they pasted.
    const named = Object.entries(refused.fields ?? {}).flatMap(([path, code]) => {
      const at = /^lines\.(\d+)/.exec(path)?.[1];
      const line = at === undefined ? undefined : lines[Number(at)]?.line;
      return line === undefined ? [] : [{ line, code }];
    });
    return named.length === 0 ? refused : { status: 'error', code: 'lines_refused', lines: named };
  }
}
