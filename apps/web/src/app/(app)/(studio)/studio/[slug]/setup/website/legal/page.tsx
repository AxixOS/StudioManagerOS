import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { LegalSettings } from '@/features/site/legal.tsx';
import { WebsiteTabs } from '@/features/site/website-tabs.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('site.legal.title') };
}

/**
 * What the studio's site says about who runs it: the facts its imprint and
 * privacy policy are made from, and its own analytics ID (plan decision 9).
 */
export default async function LegalPage({
  params,
}: PageProps<'/studio/[slug]/setup/website/legal'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const legal = await getKernel().run(commands.site.legal, {}, actor);
  if (legal.status !== 'done') notFound();

  const t = await getTranslations();
  const { profile, analyticsId, wording } = legal.output;
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('site.legal.title')}</h1>
        <p className="text-muted-foreground">{t('site.legal.lead')}</p>
      </div>
      <WebsiteTabs slug={slug} current="legal" />
      {wording.status === 'draft' && (
        // The platform's wording has not been checked yet (plan decision 9). Nobody may take it for advice.
        <p
          role="note"
          className="rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm"
        >
          {t('site.legal.draftWording', { edition: wording.edition })}
        </p>
      )}
      <LegalSettings
        slug={slug}
        profile={profile}
        analyticsId={analyticsId}
        mayPublish={roleCan(membership.role, 'site:publish')}
      />
    </div>
  );
}
