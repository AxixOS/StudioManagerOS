'use server';

import { commands } from '@studio/core';
import { getLocale } from 'next-intl/server';
import { failure, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

/**
 * Asks the assistant a question (ADR 0056). The question is kept and the jobs
 * app answers it; the screen waits by refreshing itself. Nothing here calls a model.
 */
export async function askAction(
  slug: string,
  conversationId: string | null,
  question: string,
): Promise<FormState & { conversationId?: string }> {
  const { actor } = await requireMember(slug);
  const locale = (await getLocale()) === 'de' ? 'de' : 'en';
  try {
    const result = await getKernel().run(
      commands.assistant.ask,
      { conversationId, question, locale },
      actor,
    );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    return { status: 'done', conversationId: result.output.conversationId };
  } catch (error) {
    return failure(error);
  }
}
