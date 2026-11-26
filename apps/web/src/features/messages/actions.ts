'use server';

import { commands } from '@studio/core';
import { revalidatePath } from 'next/cache';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

const base = (slug: string): string => `/studio/${slug}/messages`;

export interface Saved extends FormState {
  id?: string;
}

/** An email template as its form has it: new without an id (ADR 0059). */
export async function saveTemplateAction(
  slug: string,
  id: string | null,
  form: FormData,
): Promise<Saved> {
  const { actor } = await requireMember(slug);
  try {
    const saved = await getKernel().run(
      commands.message.saveTemplate,
      {
        ...(id === null ? {} : { id }),
        name: text(form, 'name'),
        locale: text(form, 'locale') === 'de' ? 'de' : 'en',
        kind: text(form, 'kind') === 'marketing' ? 'marketing' : 'service',
        subject: text(form, 'subject'),
        body: text(form, 'body'),
      },
      actor,
    );
    if (saved.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(`${base(slug)}/templates`);
    return { status: 'done', id: saved.output.id };
  } catch (error) {
    return failure(error);
  }
}

export interface EditedStep {
  key?: string;
  templateId: string;
  amount: number;
  unit: 'minutes' | 'hours' | 'days';
  anchor: 'after-trigger' | 'before-session' | 'after-session';
}

/** A sequence as its editor has it. Changing the steps of one that is on switches it off. */
export async function saveSequenceAction(
  slug: string,
  id: string | null,
  edited: { name: string; trigger: 'booking-confirmed' | 'enquiry-received'; steps: EditedStep[] },
): Promise<Saved & { enabled?: boolean }> {
  const { actor } = await requireMember(slug);
  try {
    const saved = await getKernel().run(
      commands.sequence.save,
      { ...(id === null ? {} : { id }), ...edited },
      actor,
    );
    if (saved.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(`${base(slug)}/sequences`);
    return { status: 'done', id: saved.output.id, enabled: saved.output.enabled };
  } catch (error) {
    return failure(error);
  }
}

export async function proposeSequenceEnableAction(
  slug: string,
  id: string,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.sequence.enable, { id }, actor));
  } catch (error) {
    return failure(error);
  }
}

export async function disableSequenceAction(slug: string, id: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.sequence.disable, { id }, actor);
    revalidatePath(`${base(slug)}/sequences/${id}`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

export async function addDomainAction(slug: string, form: FormData): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.message.addDomain, { domain: text(form, 'domain') }, actor);
    revalidatePath(`${base(slug)}/domain`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

export async function checkDomainAction(slug: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.message.checkDomain, {}, actor);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}
