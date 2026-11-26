import { emailDestination, getEnv } from '@studio/config/env';
import { commands } from '@studio/core';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { SandboxMessages } from '@/features/members/sandbox-messages.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('members.sandbox.title') };
}

/**
 * The studio's sandbox outbox: what it would have emailed, in an environment
 * that captures email instead of sending it. Where email is caught by Mailpit
 * or really sent, there is nothing to show and this page does not exist.
 */
export default async function SandboxOutboxPage({
  params,
}: PageProps<'/studio/[slug]/setup/sandbox'>) {
  const { slug } = await params;
  const { actor } = await requireMember(slug);
  if (emailDestination(getEnv()) !== 'sandbox') notFound();

  const result = await getKernel().run(commands.sandbox.listMessages, {}, actor);
  if (result.status !== 'done') notFound();
  const t = await getTranslations();

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('members.sandbox.heading')}</h1>
        <p className="text-muted-foreground">{t('members.sandbox.intro')}</p>
      </div>
      <SandboxMessages
        emails={result.output.messages.map((message) => ({
          ...message,
          capturedAt: new Date(message.capturedAt),
        }))}
      />
    </div>
  );
}
