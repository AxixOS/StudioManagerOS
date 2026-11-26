import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('messages.sequences.title') };
}

/** The studio's sequences, and whether each is switched on (ADR 0059). */
export default async function SequencesPage({
  params,
}: PageProps<'/studio/[slug]/messages/sequences'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const listed = await getKernel().run(commands.sequence.list, {}, actor);
  if (listed.status !== 'done') notFound();
  const t = await getTranslations();
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link href={`/studio/${slug}/messages`} className="underline">
            {t('messages.page.heading')}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{t('messages.sequences.heading')}</h1>
        <p className="text-muted-foreground">{t('messages.sequences.intro')}</p>
      </div>
      {roleCan(membership.role, 'messages:edit') && (
        <div>
          <Link
            href={`/studio/${slug}/messages/sequences/new`}
            className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            {t('messages.sequences.new')}
          </Link>
        </div>
      )}
      <Card>
        <CardContent className="pt-6">
          {listed.output.sequences.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('messages.sequences.none')}</p>
          ) : (
            <ul className="grid gap-2">
              {listed.output.sequences.map((sequence) => (
                <li key={sequence.id} className="rounded-lg border p-3 text-sm">
                  <Link
                    href={`/studio/${slug}/messages/sequences/${sequence.id}`}
                    className="font-medium underline"
                  >
                    {sequence.name}
                  </Link>
                  {' · '}
                  {t(`messages.triggers.${sequence.trigger}`)}
                  {' · '}
                  {sequence.enabled ? t('messages.sequence.on') : t('messages.sequence.off')}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
