'use server';

import { commands } from '@studio/core';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getAuth } from '@/server/auth.ts';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { actorOutside, requireMember, requireUser } from '@/server/session.ts';

const personName = z.string().trim().min(2, 'name_too_short').max(80, 'name_too_long');

const profileOf = (form: FormData) => ({
  name: text(form, 'name'),
  defaultLocale: text(form, 'defaultLocale'),
  timeZone: text(form, 'timeZone'),
  currency: text(form, 'currency'),
});

/** A signed-in person creates a studio and becomes its owner. */
export async function createStudioAction(_previous: FormState, form: FormData): Promise<FormState> {
  const person = await requireUser('/new-studio');

  // A new account has no name yet. Ask for it here, where it is first needed.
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
      commands.studio.create,
      { ...profileOf(form), slug: text(form, 'slug') } as never,
      actorOutside(person, null),
    );
    if (result.status !== 'done') return { status: 'error', code: 'unexpected' };
    slug = result.output.slug;
  } catch (error) {
    return failure(error);
  }

  if (needsName && yourName.success) {
    await getAuth().api.updateUser({ body: { name: yourName.data }, headers: await headers() });
  }
  redirect(`/studio/${slug}`);
}

export async function updateStudioProfileAction(
  slug: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.studio.updateProfile, profileOf(form) as never, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(`/studio/${slug}`, 'layout');
  return { status: 'done' };
}
