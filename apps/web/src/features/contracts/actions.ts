'use server';

import { commands } from '@studio/core';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

const list = (slug: string): string => `/studio/${slug}/contracts`;

export interface Created extends FormState {
  id?: string;
}

/** Copies the platform's starter templates into the studio (ADR 0058). */
export async function addStartersAction(slug: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.contract.addStarters, {}, actor);
    revalidatePath(`${list(slug)}/templates`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

/** A template as its form has it: new without an id. */
export async function saveTemplateAction(
  slug: string,
  id: string | null,
  form: FormData,
): Promise<Created> {
  const { actor } = await requireMember(slug);
  try {
    const saved = await getKernel().run(
      commands.contract.saveTemplate,
      {
        ...(id === null ? {} : { id }),
        name: text(form, 'name'),
        locale: text(form, 'locale') === 'de' ? 'de' : 'en',
        body: text(form, 'body'),
      },
      actor,
    );
    if (saved.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(`${list(slug)}/templates`);
    return { status: 'done', id: saved.output.id };
  } catch (error) {
    return failure(error);
  }
}

export async function archiveTemplateAction(
  slug: string,
  id: string,
  archived: boolean,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.contract.archiveTemplate, { id, archived }, actor);
    revalidatePath(`${list(slug)}/templates`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

/** Starts a contract for a client from a template. */
export async function createContractAction(slug: string, form: FormData): Promise<Created> {
  const { actor } = await requireMember(slug);
  const appointment = text(form, 'appointmentId');
  try {
    const made = await getKernel().run(
      commands.contract.create,
      {
        clientId: text(form, 'clientId'),
        templateId: text(form, 'templateId'),
        appointmentId: appointment === '' ? null : appointment,
      },
      actor,
    );
    if (made.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(list(slug));
    return { status: 'done', id: made.output.id };
  } catch (error) {
    return failure(error);
  }
}

/** A draft as its editor has it: title, text, and what was typed into each field. */
export async function updateContractAction(
  slug: string,
  id: string,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const values: Record<string, string> = {};
  for (const [name, value] of form.entries()) {
    if (name.startsWith('field:') && typeof value === 'string') values[name.slice(6)] = value;
  }
  const appointment = text(form, 'appointmentId');
  try {
    await getKernel().run(
      commands.contract.update,
      {
        id,
        title: text(form, 'title'),
        body: text(form, 'body'),
        appointmentId: appointment === '' ? null : appointment,
        values,
      },
      actor,
    );
    revalidatePath(`${list(slug)}/${id}`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

/** Puts a draft aside, or brings it back (the undo of putting it aside). */
export async function putAsideAction(slug: string, id: string, aside: boolean): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.contract.putAside, { id, aside }, actor);
    revalidatePath(list(slug));
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

export async function proposeContractSendAction(slug: string, id: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.contract.send, { id }, actor));
  } catch (error) {
    return failure(error);
  }
}

/**
 * The studio's signature (ADR 0058): the person signs themselves. The address
 * and browser kept with it are the request's, read here and never from the form.
 */
export async function countersignAction(
  slug: string,
  id: string,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  // The box is the consent: without it nothing is signed, and the command is not asked.
  if (form.get('consent') !== 'yes') {
    return { status: 'error', code: 'invalid_input', fields: { consent: 'required' } };
  }
  const asked = await headers();
  const forwarded = asked.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = forwarded !== undefined && forwarded !== '' ? forwarded : asked.get('x-real-ip');
  try {
    await getKernel().run(
      commands.contract.countersign,
      {
        id,
        name: text(form, 'name'),
        signature: { method: 'typed', name: text(form, 'signature') },
        consent: true,
        evidence: {
          ipAddress: ip === null || ip === '' ? null : ip.slice(0, 64),
          userAgent: asked.get('user-agent')?.slice(0, 512) ?? null,
        },
      },
      actor,
    );
    revalidatePath(`${list(slug)}/${id}`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}
