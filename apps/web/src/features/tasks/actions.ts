'use server';

import { commands } from '@studio/core';
import { revalidatePath } from 'next/cache';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

const orNull = (value: string): string | null => (value === '' ? null : value);

/** A task as its form has it (ADR 0059). */
export async function addTaskAction(slug: string, form: FormData): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(
      commands.task.add,
      {
        title: text(form, 'title'),
        dueOn: orNull(text(form, 'dueOn')),
        assigneeId: orNull(text(form, 'assigneeId')),
        clientId: orNull(text(form, 'clientId')),
      },
      actor,
    );
    revalidatePath(`/studio/${slug}/tasks`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

export async function doneTaskAction(slug: string, id: string, done: boolean): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.task.done, { id, done }, actor);
    revalidatePath(`/studio/${slug}/tasks`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

/** An automation as its form has it: when something happens, add a task. */
export async function saveAutomationAction(slug: string, form: FormData): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const trigger = text(form, 'trigger');
  try {
    await getKernel().run(
      commands.automation.save,
      {
        name: text(form, 'name'),
        trigger:
          trigger === 'booking-confirmed' || trigger === 'contract-executed'
            ? trigger
            : 'enquiry-received',
        action: {
          kind: 'add-task',
          title: text(form, 'title'),
          dueInDays: Number(text(form, 'dueInDays') || '0'),
          assigneeId: orNull(text(form, 'assigneeId')),
        },
      },
      actor,
    );
    revalidatePath(`/studio/${slug}/tasks/automations`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}

export async function switchAutomationAction(
  slug: string,
  id: string,
  enabled: boolean,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.automation.switch, { id, enabled }, actor);
    revalidatePath(`/studio/${slug}/tasks/automations`);
    return { status: 'done' };
  } catch (error) {
    return failure(error);
  }
}
