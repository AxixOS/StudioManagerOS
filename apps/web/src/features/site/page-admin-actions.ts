'use server';

import { commands } from '@studio/core';
import { pagePathFromTyped, type PageKind } from '@studio/core/site';
import { revalidatePath } from 'next/cache';
import type { FormState } from '@/features/shell/form-state.ts';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState as toPreview } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

export interface CreatedState extends FormState {
  /** The new page, to open its editor. */
  pageId?: string;
}

/**
 * Adds a page to the site as a draft with a name and nothing else on it yet.
 * Nothing is public: the page is written in the editor and published from there.
 */
export async function createPageAction(
  slug: string,
  page: { kind: PageKind; locale: 'de' | 'en'; title: string; address: string; inMenu: boolean },
): Promise<CreatedState> {
  const { actor } = await requireMember(slug);
  // What a person types as an address: `preise`, `/Preise/`. The command takes the one spelling.
  const path = pagePathFromTyped(page.address);
  if (path === undefined) {
    return { status: 'error', code: 'invalid_input', fields: { address: 'path_invalid' } };
  }
  try {
    const kernel = getKernel();
    let navOrder: number | null = null;
    if (page.inMenu && page.kind === 'page') {
      // Last in the menu of its language. Its place can be changed later.
      const list = await kernel.run(commands.page.list, {}, actor);
      if (list.status !== 'done') return { status: 'error', code: 'unexpected' };
      const taken = list.output.pages
        .filter((other) => other.locale === page.locale)
        .flatMap((other) => (other.navOrder === null ? [] : [other.navOrder]));
      navOrder = Math.min(999, Math.max(-1, ...taken) + 1);
    }
    const result = await kernel.run(
      commands.page.create,
      {
        kind: page.kind,
        locale: page.locale,
        path,
        navOrder,
        document: { title: page.title, seoTitle: null, seoDescription: null, blocks: [] },
      },
      actor,
    );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(`/studio/${slug}/setup/website`);
    return { status: 'done', pageId: result.output.id };
  } catch (error) {
    const refused = failure(error);
    // The command names its fields as it knows them; the form knows the address as "address".
    const fields = Object.fromEntries(
      Object.entries(refused.fields ?? {}).map(([name, code]) => [
        name === 'path' ? 'address' : name.replace(/^document\./, ''),
        code,
      ]),
    );
    return refused.code === 'path_taken'
      ? { status: 'error', code: 'invalid_input', fields: { address: 'path_taken' } }
      : { ...refused, fields };
  }
}

/** Asks to give a page another address. Nothing moves until a person approves it. */
export async function proposeMoveAction(
  slug: string,
  pageId: string,
  address: string,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  const path = pagePathFromTyped(address);
  if (path === undefined) return { status: 'error', code: 'path_invalid' };
  try {
    return toPreview(await getKernel().run(commands.page.move, { pageId, path }, actor));
  } catch (error) {
    return failure(error);
  }
}
