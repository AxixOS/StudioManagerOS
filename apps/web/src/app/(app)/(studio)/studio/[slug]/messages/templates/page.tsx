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
  return { title: t('messages.templates.title') };
}

/** The studio's email templates (ADR 0059). */
export default async function TemplatesPage({
  params,
}: PageProps<'/studio/[slug]/messages/templates'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const listed = await getKernel().run(commands.message.templates, {}, actor);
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
        <h1 className="text-3xl font-semibold tracking-tight">{t('messages.templates.heading')}</h1>
      </div>
      {roleCan(membership.role, 'messages:edit') && (
        <div>
          <Link
            href={`/studio/${slug}/messages/templates/new`}
            className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            {t('messages.templates.new')}
          </Link>
        </div>
      )}
      <Card>
        <CardContent className="pt-6">
          {listed.output.templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('messages.templates.none')}</p>
          ) : (
            <ul className="grid gap-2">
              {listed.output.templates.map((template) => (
                <li key={template.id} className="rounded-lg border p-3 text-sm">
                  <Link
                    href={`/studio/${slug}/messages/templates/${template.id}`}
                    className="font-medium underline"
                  >
                    {template.name}
                  </Link>
                  {' · '}
                  {template.kind === 'marketing'
                    ? t('messages.kinds.marketing')
                    : t('messages.kinds.service')}
                  {' · '}
                  {template.locale === 'de' ? t('messages.locales.de') : t('messages.locales.en')}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
