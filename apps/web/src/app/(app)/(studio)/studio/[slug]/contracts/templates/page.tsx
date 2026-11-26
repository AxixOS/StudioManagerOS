import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AddStarters, ArchiveTemplate } from '@/features/contracts/template-buttons.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('contracts.templates.title') };
}

/** The studio's contract templates (ADR 0058): the starters, its own, and the archived ones. */
export default async function TemplatesPage({
  params,
}: PageProps<'/studio/[slug]/contracts/templates'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const listed = await getKernel().run(commands.contract.templates, { archived: true }, actor);
  if (listed.status !== 'done') notFound();
  const { templates, starterWording, startersLeft } = listed.output;
  const t = await getTranslations();
  const mayEdit = roleCan(membership.role, 'contracts:edit');
  const fromStarters = templates.some((template) => template.starter !== null);
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link href={`/studio/${slug}/contracts`} className="underline">
            {t('contracts.page.heading')}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('contracts.templates.heading')}
        </h1>
        <p className="text-muted-foreground">{t('contracts.templates.intro')}</p>
      </div>
      {starterWording === 'draft' && (fromStarters || startersLeft > 0) && (
        <p
          role="note"
          className="rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm"
        >
          {t('contracts.templates.draftWording')}
        </p>
      )}
      {mayEdit && (
        <div className="flex flex-wrap gap-3">
          <Link
            href={`/studio/${slug}/contracts/templates/new`}
            className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            {t('contracts.templates.new')}
          </Link>
          {startersLeft > 0 && <AddStarters slug={slug} />}
        </div>
      )}
      <Card>
        <CardContent className="pt-6">
          {templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('contracts.templates.none')}</p>
          ) : (
            <ul className="grid gap-2">
              {templates.map((template) => (
                <li
                  key={template.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
                >
                  <span className="min-w-0">
                    <Link
                      href={`/studio/${slug}/contracts/templates/${template.id}`}
                      className="font-medium underline"
                    >
                      {template.name}
                    </Link>
                    {' · '}
                    {t(`contracts.template.locales.${template.locale}`)}
                    {template.starter !== null && ` · ${t('contracts.templates.starter')}`}
                    {template.archived && ` · ${t('contracts.templates.archived')}`}
                    {template.unknownFields.length > 0 &&
                      ` · ${t('contracts.templates.unknownFields', {
                        fields: template.unknownFields.map((field) => `[${field}]`).join(', '),
                      })}`}
                  </span>
                  {mayEdit && (
                    <ArchiveTemplate slug={slug} id={template.id} archived={template.archived} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
