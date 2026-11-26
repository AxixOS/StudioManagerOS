import { commands } from '@studio/core';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('questionnaires.answers.title') };
}

/** What one client was asked and answered (ADR 0058), against the questions as they were sent. */
export default async function AnswersPage({
  params,
}: PageProps<'/studio/[slug]/questionnaires/answers/[requestId]'>) {
  const { slug, requestId } = await params;
  if (!UUID.test(requestId)) notFound();
  const { actor } = await requireMember(slug);
  const viewed = await getKernel().run(commands.questionnaire.answers, { requestId }, actor);
  if (viewed.status !== 'done') notFound();
  const request = viewed.output;
  const t = await getTranslations();
  const locale = await getLocale();
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
  const written = (key: string, kind: string): string => {
    const answer = request.answers?.[key];
    if (answer === undefined) return t('questionnaires.answers.none');
    if (typeof answer === 'boolean') {
      return answer ? t('questionnaires.answers.yes') : t('questionnaires.answers.no');
    }
    if (Array.isArray(answer)) return answer.join(', ');
    return kind === 'date' ? day(`${answer}T12:00:00Z`) : answer;
  };
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link
            href={`/studio/${slug}/questionnaires/${request.questionnaireId}`}
            className="underline"
          >
            {request.title}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('questionnaires.answers.heading')}
        </h1>
        <p className="text-muted-foreground" role="status">
          {request.answeredAt === null
            ? t('questionnaires.sent.waiting', { day: day(request.openUntil) })
            : t('questionnaires.sent.answered', { day: day(request.answeredAt) })}
        </p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-4">
            {request.questions.map((question) => (
              <div key={question.key}>
                <dt className="text-sm font-semibold">{question.label}</dt>
                <dd className="mt-1 whitespace-pre-line text-sm">
                  {written(question.key, question.kind)}
                </dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
