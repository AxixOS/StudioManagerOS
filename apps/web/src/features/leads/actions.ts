'use server';

import { commands } from '@studio/core';
import { revalidatePath } from 'next/cache';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

const screens = (slug: string): string => `/studio/${slug}/leads`;

/** Moves an enquiry along the pipeline, or puts it away. */
export async function setLeadStatusAction(
  slug: string,
  leadId: string,
  status: 'new' | 'contacted' | 'archived',
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.lead.setStatus, { leadId, status }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(screens(slug), 'layout');
  return { status: 'done' };
}

/** Says an enquiry is not spam after all, or that it is. */
export async function setLeadSuspectAction(
  slug: string,
  leadId: string,
  suspect: boolean,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.lead.setSuspect, { leadId, suspect }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(screens(slug), 'layout');
  return { status: 'done' };
}

export type ConvertCheck =
  | {
      status: 'done';
      client: { id: string | null; name: string; isNew: boolean };
      company: { id: string | null; name: string; isNew: boolean } | null;
    }
  | (FormState & { status: 'error' });

/** Which client and company converting would lead to. Writes nothing. */
export async function checkConvertAction(
  slug: string,
  leadId: string,
  companyName: string,
): Promise<ConvertCheck> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(
      commands.lead.convertCheck,
      { leadId, companyName },
      actor,
    );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    return { status: 'done', ...result.output };
  } catch (error) {
    return failure(error) as FormState & { status: 'error' };
  }
}

/** Makes an enquiry a client. Answers with the client, so the screen can open it. */
export async function convertLeadAction(
  slug: string,
  leadId: string,
  companyName: string,
): Promise<{ status: 'done'; clientId: string; name: string } | (FormState & { status: 'error' })> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.lead.convert, { leadId, companyName }, actor);
    if (result.status !== 'done' || result.output.client.id === null) {
      return { status: 'error', code: 'unexpected' };
    }
    revalidatePath(screens(slug), 'layout');
    return { status: 'done', clientId: result.output.client.id, name: result.output.client.name };
  } catch (error) {
    return failure(error) as FormState & { status: 'error' };
  }
}

/** Adds an address, a domain or a word to the studio's block list. */
export async function addBlockAction(
  slug: string,
  kind: string,
  value: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    // The kind arrives as the browser sent it; the command checks it.
    await getKernel().run(commands.leadBlock.add, { kind, value } as never, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(`${screens(slug)}/blocked`);
  return { status: 'done' };
}

export async function removeBlockAction(slug: string, blockId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.leadBlock.remove, { blockId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(`${screens(slug)}/blocked`);
  return { status: 'done' };
}

const orNull = (value: string): string | null => (value.trim() === '' ? null : value);

/** Types in an enquiry that came by telephone, by email or in person. Answers with it, so it can be opened. */
export async function addLeadAction(
  slug: string,
  form: FormData,
): Promise<{ status: 'done'; leadId: string } | (FormState & { status: 'error' })> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(
      commands.lead.add,
      {
        name: text(form, 'name'),
        email: text(form, 'email'),
        phone: orNull(text(form, 'phone')),
        companyName: orNull(text(form, 'companyName')),
        leadSourceId: orNull(text(form, 'leadSourceId')),
        message: orNull(text(form, 'message')),
      },
      actor,
    );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(screens(slug), 'layout');
    return { status: 'done', leadId: result.output.id };
  } catch (error) {
    return failure(error) as FormState & { status: 'error' };
  }
}

type Actor = Awaited<ReturnType<typeof requireMember>>['actor'];

/** Runs one change to the list of lead sources, and refreshes the list. */
async function changeSources(
  slug: string,
  actor: Actor,
  change: (as: Actor) => Promise<unknown>,
): Promise<FormState> {
  try {
    await change(actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(`${screens(slug)}/sources`);
  return { status: 'done' };
}

export async function addSourceAction(slug: string, name: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  return changeSources(slug, actor, (as) => getKernel().run(commands.leadSource.add, { name }, as));
}

export async function renameSourceAction(
  slug: string,
  sourceId: string,
  name: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  return changeSources(slug, actor, (as) =>
    getKernel().run(commands.leadSource.rename, { sourceId, name }, as),
  );
}

export async function removeSourceAction(slug: string, sourceId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  return changeSources(slug, actor, (as) =>
    getKernel().run(commands.leadSource.remove, { sourceId }, as),
  );
}

export async function restoreSourceAction(slug: string, sourceId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  return changeSources(slug, actor, (as) =>
    getKernel().run(commands.leadSource.restore, { sourceId }, as),
  );
}

/** Books the time an AI assistant asked for (ADR 0057): a proposal, so a person sees who and when first. */
export async function proposeBookAction(slug: string, leadId: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.lead.book, { leadId }, actor));
  } catch (error) {
    return failure(error);
  }
}
