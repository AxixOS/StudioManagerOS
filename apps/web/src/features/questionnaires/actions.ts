'use server';

import { commands } from '@studio/core';
import { revalidatePath } from 'next/cache';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

const list = (slug: string): string => `/studio/${slug}/questionnaires`;

export interface EditedQuestion {
  /** Absent for a question added in this edit: the command makes its key. */
  key?: string;
  kind: 'short' | 'long' | 'choice' | 'choices' | 'date' | 'yes-no';
  label: string;
  help: string;
  required: boolean;
  options: string[];
}

export interface SavedQuestionnaire extends FormState {
  id?: string;
}

/** A questionnaire as its editor has it (ADR 0058): new without an id. */
export async function saveQuestionnaireAction(
  slug: string,
  id: string | null,
  edited: { title: string; intro: string; questions: EditedQuestion[] },
): Promise<SavedQuestionnaire> {
  const { actor } = await requireMember(slug);
  try {
    const saved = await getKernel().run(
      commands.questionnaire.save,
      { ...(id === null ? {} : { id }), ...edited },
      actor,
    );
    if (saved.status !== 'done') return { status: 'error', code: 'unexpected' };
    revalidatePath(list(slug));
    return { status: 'done', id: saved.output.id };
  } catch (error) {
    return failure(error);
  }
}

export async function archiveQuestionnaireAction(
  slug: string,
  id: string,
  archived: boolean,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.questionnaire.archive, { id, archived }, actor);
    revalidatePath(list(slug));
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

export async function proposeQuestionnaireSendAction(
  slug: string,
  questionnaireId: string,
  clientId: string,
  locale: 'de' | 'en',
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(
      await getKernel().run(
        commands.questionnaire.send,
        { questionnaireId, clientId, locale },
        actor,
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
