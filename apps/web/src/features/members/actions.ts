'use server';

import { commands } from '@studio/core';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getAuth } from '@/server/auth.ts';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { actorOutside, requireMember, requireUser } from '@/server/session.ts';

/**
 * Step one of inviting a colleague. Nothing is sent here: `member.invite` is a
 * command that sends, so the command layer stores it as a proposal and returns
 * the preview for the person to check (ADR 0020).
 */
export async function proposeInvitationAction(
  slug: string,
  _previous: ProposalState,
  form: FormData,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(
      commands.member.invite,
      { email: text(form, 'email'), role: text(form, 'role') } as never,
      actor,
    );
    if (result.status !== 'proposed') return { status: 'error', code: 'unexpected' };
    const { id, preview } = result.proposal;
    return {
      status: 'done',
      proposal: {
        id,
        facts: Object.fromEntries(preview.facts.map((fact) => [fact.key, fact.value])),
      },
    };
  } catch (error) {
    return failure(error);
  }
}

export async function withdrawInvitationAction(
  slug: string,
  invitationId: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.member.revokeInvitation, { invitationId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(`/studio/${slug}/setup/team`);
  return { status: 'done' };
}

/** The Undo of a withdrawal. */
export async function restoreInvitationAction(
  slug: string,
  invitationId: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.member.restoreInvitation, { invitationId }, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(`/studio/${slug}/setup/team`);
  return { status: 'done' };
}

const personName = z.string().trim().min(2, 'name_too_short').max(80, 'name_too_long');

/** The invited person accepts. They are signed in, but not yet a member of the studio. */
export async function acceptInvitationAction(
  studioId: string,
  invitationId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const person = await requireUser(`/join/${studioId}/${invitationId}`);

  const needsName = person.name.trim() === '';
  const yourName = personName.safeParse(text(form, 'yourName'));
  if (needsName && !yourName.success) {
    return {
      status: 'error',
      code: 'invalid_input',
      fields: { yourName: yourName.error.issues[0]?.message ?? 'invalid' },
    };
  }

  let slug: string;
  try {
    const result = await getKernel().run(
      commands.member.acceptInvitation,
      { invitationId },
      actorOutside(person, studioId),
    );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    slug = result.output.studioSlug;
  } catch (error) {
    return failure(error);
  }

  if (needsName && yourName.success) {
    await getAuth().api.updateUser({ body: { name: yourName.data }, headers: await headers() });
  }
  redirect(`/studio/${slug}`);
}
