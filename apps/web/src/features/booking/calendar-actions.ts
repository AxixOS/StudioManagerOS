'use server';

import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import type { Route } from 'next';
import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { failure, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';
import { googleAuthUrl } from './google.ts';

/**
 * Sends the owner to Google to allow the studio's calendar to be read. Nothing
 * is kept yet: the connection is made when Google sends them back, by the
 * command, which checks again that they may.
 */
export async function connectCalendarAction(slug: string): Promise<void> {
  const { person, membership } = await requireMember(slug);
  if (!roleCan(membership.role, 'calendar:connect')) notFound();
  const url = googleAuthUrl(membership.studioId, person.id, new Date());
  if (url === undefined) notFound();
  // Google's own address (or its stand-in), not one of the app's routes.
  redirect(url as Route);
}

/** Forgets the studio's calendar, and the busy times read from it, at once. */
export async function disconnectCalendarAction(slug: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.calendar.disconnect, {}, actor);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(`/studio/${slug}/calendar`, 'layout');
  return { status: 'done' };
}
