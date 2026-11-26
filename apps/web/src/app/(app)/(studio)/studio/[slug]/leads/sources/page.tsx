import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SourceList } from '@/features/leads/source-list.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('leads.sources.title') };
}

/** Where the studio's enquiries come from (ADR 0045). */
export default async function SourcesPage({ params }: PageProps<'/studio/[slug]/leads/sources'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const result = await getKernel().run(commands.leadSource.list, {}, actor);
  if (result.status !== 'done') notFound();
  const t = await getTranslations();
  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/leads` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('leads.detail.back')}
      </Link>
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('leads.sources.heading')}</h1>
        <p className="text-muted-foreground">{t('leads.sources.intro')}</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <SourceList
            slug={slug}
            sources={result.output.sources}
            mayEdit={roleCan(membership.role, 'leads:edit')}
          />
        </CardContent>
      </Card>
    </div>
  );
}
