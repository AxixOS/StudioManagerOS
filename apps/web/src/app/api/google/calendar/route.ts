/**
 * Where Google sends the owner back after they allowed the studio's calendar
 * to be read (ADR 0048). The signed state names the studio and the person; the
 * one-time code is sealed at once and handed to the command, and a job
 * exchanges it. Nothing Google sent is shown or kept in the clear.
 */
import { getEnv } from '@studio/config/env';
import { commands } from '@studio/core';
import { readState, seal } from '@studio/core/booking';
import type { Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { callbackUrl } from '@/features/booking/google.ts';
import { getKernel } from '@/server/kernel.ts';
import { membershipsOf, requireMember, requireUser } from '@/server/session.ts';

export const dynamic = 'force-dynamic';

const MAX_CODE = 2_000;

export async function GET(request: Request): Promise<never> {
  const asked = new URL(request.url).searchParams;
  const person = await requireUser('/');
  const { AUTH_SECRET } = getEnv();
  const state = readState(AUTH_SECRET, asked.get('state'), new Date());
  // A state this app did not sign, an old one, or somebody else's: as if the address did not exist.
  if (state === undefined || state.userId !== person.id) notFound();
  const membership = (await membershipsOf(person.id)).find(
    (candidate) => candidate.studioId === state.studioId,
  );
  if (membership === undefined) notFound();
  const slug = membership.slug;
  const { actor } = await requireMember(slug);
  const back = (outcome: 'connecting' | 'refused' | 'failed'): Route =>
    `/studio/${slug}/calendar/booking?calendar=${outcome}` as Route;

  // The owner said no at Google, or Google sent something that is no code.
  const code = asked.get('code') ?? '';
  if (code === '' || code.length > MAX_CODE) redirect(back('refused'));

  let connected = true;
  try {
    await getKernel().run(
      commands.calendar.connect,
      { sealedCode: seal(AUTH_SECRET, code), redirectUri: callbackUrl() },
      actor,
    );
  } catch {
    connected = false;
  }
  redirect(back(connected ? 'connecting' : 'failed'));
}
