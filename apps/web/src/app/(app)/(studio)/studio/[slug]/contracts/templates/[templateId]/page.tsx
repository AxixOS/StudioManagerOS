import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TemplateEditor } from '@/features/contracts/template-editor.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('contracts.templates.title') };
}

/** One contract template, or a new one at `new` (ADR 0058). */
export default async function TemplatePage({
  params,
}: PageProps<'/studio/[slug]/contracts/templates/[templateId]'>) {
  const { slug, templateId } = await params;
  const isNew = templateId === 'new';
  if (!isNew && !UUID.test(templateId)) notFound();
  const { actor, membership } = await requireMember(slug);
  if (!roleCan(membership.role, 'contracts:edit')) notFound();
  const listed = await getKernel().run(commands.contract.templates, { archived: true }, actor);
  if (listed.status !== 'done') notFound();
  const template = isNew ? null : listed.output.templates.find((each) => each.id === templateId);
  if (template === undefined) notFound();
  const t = await getTranslations();
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link href={`/studio/${slug}/contracts/templates`} className="underline">
            {t('contracts.templates.heading')}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {template === null ? t('contracts.templates.new') : template.name}
        </h1>
      </div>
      {template?.starter !== null &&
        template !== null &&
        listed.output.starterWording === 'draft' && (
          <p
            role="note"
            className="rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm"
          >
            {t('contracts.templates.draftWording')}
          </p>
        )}
      {template !== null && template.unknownFields.length > 0 && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {t('contracts.templates.unknownFields', {
            fields: template.unknownFields.map((field) => `[${field}]`).join(', '),
          })}
        </p>
      )}
      <Card>
        <CardContent className="pt-6">
          <TemplateEditor
            slug={slug}
            template={
              template === null
                ? null
                : {
                    id: template.id,
                    name: template.name,
                    locale: template.locale,
                    body: template.body,
                  }
            }
          />
        </CardContent>
      </Card>
    </div>
  );
}
