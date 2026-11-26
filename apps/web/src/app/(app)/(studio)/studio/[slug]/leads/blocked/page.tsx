import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BlockList } from '@/features/leads/block-list.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('leads.blocked.title') };
}

/** The addresses, domains and words the studio never wants a form from (ADR 0045). */
export default async function BlockedPage({ params }: PageProps<'/studio/[slug]/leads/blocked'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const result = await getKernel().run(commands.leadBlock.list, {}, actor);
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
        <h1 className="text-3xl font-semibold tracking-tight">{t('leads.blocked.heading')}</h1>
        <p className="text-muted-foreground">{t('leads.blocked.intro')}</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <BlockList
            slug={slug}
            blocks={result.output.blocks}
            mayEdit={roleCan(membership.role, 'leads:edit')}
          />
        </CardContent>
      </Card>
    </div>
  );
}
