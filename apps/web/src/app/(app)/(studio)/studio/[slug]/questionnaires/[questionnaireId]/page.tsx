import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { QuestionnaireEditor } from '@/features/questionnaires/questionnaire-editor.tsx';
import { SendQuestionnaire } from '@/features/questionnaires/send-questionnaire.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('questionnaires.page.title') };
}

/** One questionnaire, or a new one at `new` (ADR 0058): its questions, sending it, and who answered. */
export default async function QuestionnairePage({
  params,
}: PageProps<'/studio/[slug]/questionnaires/[questionnaireId]'>) {
  const { slug, questionnaireId } = await params;
  const isNew = questionnaireId === 'new';
  if (!isNew && !UUID.test(questionnaireId)) notFound();
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();
  const viewed = isNew
    ? undefined
    : await kernel.run(commands.questionnaire.view, { id: questionnaireId }, actor);
  if (viewed !== undefined && viewed.status !== 'done') notFound();
  const questionnaire = viewed?.status === 'done' ? viewed.output : null;
  const maySend = !isNew && roleCan(membership.role, 'questionnaires:send');
  const clients = maySend ? await kernel.run(commands.client.list, {}, actor) : undefined;
  const t = await getTranslations();
  const locale = await getLocale();
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link href={`/studio/${slug}/questionnaires`} className="underline">
            {t('questionnaires.page.heading')}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {questionnaire?.title ?? t('questionnaires.page.new')}
        </h1>
      </div>
      {roleCan(membership.role, 'questionnaires:edit') && (
        <Card>
          <CardContent className="pt-6">
            <QuestionnaireEditor
              slug={slug}
              questionnaire={
                questionnaire === null
                  ? null
                  : {
                      id: questionnaire.id,
                      title: questionnaire.title,
                      intro: questionnaire.intro,
                      questions: questionnaire.questions,
                    }
              }
            />
          </CardContent>
        </Card>
      )}
      {questionnaire !== null && maySend && clients?.status === 'done' && (
        <Card>
          <CardContent className="grid gap-3 pt-6">
            <h2 className="text-lg font-semibold">{t('questionnaires.send.heading')}</h2>
            <SendQuestionnaire
              slug={slug}
              questionnaireId={questionnaire.id}
              clients={clients.output.clients.map((client) => ({
                id: client.id,
                name: client.name,
                email: client.email,
              }))}
            />
          </CardContent>
        </Card>
      )}
      {questionnaire !== null && (
        <Card>
          <CardContent className="grid gap-3 pt-6">
            <h2 className="text-lg font-semibold">{t('questionnaires.sent.heading')}</h2>
            {questionnaire.sent.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('questionnaires.sent.none')}</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {questionnaire.sent.map((request) => (
                  <li key={request.id} className="rounded-lg border p-3">
                    <Link
                      href={`/studio/${slug}/questionnaires/answers/${request.id}`}
                      className="font-medium underline"
                    >
                      {request.client.name}
                    </Link>
                    {' · '}
                    {request.answeredAt === null
                      ? t('questionnaires.sent.waiting', { day: day(request.openUntil) })
                      : t('questionnaires.sent.answered', { day: day(request.answeredAt) })}
                    {request.remindedAt !== null &&
                      request.answeredAt === null &&
                      ` · ${t('questionnaires.sent.reminded')}`}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
