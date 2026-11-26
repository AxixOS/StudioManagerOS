import { commands } from '@studio/core';
import { isCommandError } from '@studio/core/kernel';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { acceptInvitationAction } from '@/features/members/actions.ts';
import { AcceptInvitationForm } from '@/features/members/accept-invitation-form.tsx';
import { getKernel } from '@/server/kernel.ts';
import { actorOutside, requireUser } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('members.join.title') };
}

const address = z.object({ studioId: z.uuid(), invitationId: z.uuid() });

/**
 * Where an invitation email leads. The link carries no secret: it names the
 * invitation, and only someone signed in with the invited address can see or
 * accept it. Anyone else is told that it is not available, in the same words
 * whether it exists or not.
 */
export default async function JoinPage({ params }: PageProps<'/join/[studioId]/[invitationId]'>) {
  const parsed = address.safeParse(await params);
  if (!parsed.success) notFound();
  const { studioId, invitationId } = parsed.data;
  const person = await requireUser(`/join/${studioId}/${invitationId}`);
  const t = await getTranslations();

  const invitation = await getKernel()
    .run(commands.member.viewInvitation, { invitationId }, actorOutside(person, studioId))
    .then((result) => (result.status === 'done' ? result.output : undefined))
    .catch((error: unknown) => {
      if (isCommandError(error)) return undefined;
      throw error;
    });

  if (invitation === undefined) {
    return (
      <main className="mx-auto grid max-w-md gap-4 px-5 py-16">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('members.join.unavailable.heading')}
        </h1>
        <p className="text-muted-foreground">
          {t('members.join.unavailable.body', { email: person.email })}
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto grid max-w-md gap-6 px-5 py-16">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('members.join.heading', { studio: invitation.studioName })}
        </h1>
        <p className="text-muted-foreground">
          {t('members.join.body', {
            studio: invitation.studioName,
            role: t(`shell.roles.${invitation.role}`),
          })}
        </p>
      </div>
      <Card>
        <CardContent className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            {t('members.join.signedInAs', { email: person.email })}
          </p>
          <AcceptInvitationForm
            action={acceptInvitationAction.bind(null, studioId, invitationId)}
            askName={person.name.trim() === ''}
          />
        </CardContent>
      </Card>
    </main>
  );
}
