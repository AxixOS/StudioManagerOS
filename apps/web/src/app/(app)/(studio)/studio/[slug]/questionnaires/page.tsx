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
  return { title: t('questionnaires.page.title') };
}

/** The studio's questionnaires (ADR 0058), and a new one. */
export default async function QuestionnairesPage({
  params,
}: PageProps<'/studio/[slug]/questionnaires'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const listed = await getKernel().run(commands.questionnaire.list, {}, actor);
  if (listed.status !== 'done') notFound();
  const t = await getTranslations();
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('questionnaires.page.heading')}
        </h1>
        <p className="text-muted-foreground">{t('questionnaires.page.intro')}</p>
      </div>
      {roleCan(membership.role, 'questionnaires:edit') && (
        <div>
          <Link
            href={`/studio/${slug}/questionnaires/new`}
            className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            {t('questionnaires.page.new')}
          </Link>
        </div>
      )}
      <Card>
        <CardContent className="pt-6">
          {listed.output.questionnaires.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('questionnaires.page.none')}</p>
          ) : (
            <ul className="grid gap-2">
              {listed.output.questionnaires.map((questionnaire) => (
                <li key={questionnaire.id} className="rounded-lg border p-3 text-sm">
                  <Link
                    href={`/studio/${slug}/questionnaires/${questionnaire.id}`}
                    className="font-medium underline"
                  >
                    {questionnaire.title}
                  </Link>
                  {' · '}
                  {t('questionnaires.page.questions', { count: questionnaire.questions })}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
