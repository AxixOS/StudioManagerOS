import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Redirects } from '@/features/site/redirects.tsx';
import { WebsiteTabs } from '@/features/site/website-tabs.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('site.redirects.title') };
}

/**
 * The addresses of the studio's site that lead somewhere else: pages that
 * moved, and the addresses of the website the studio had before.
 */
export default async function RedirectsPage({
  params,
}: PageProps<'/studio/[slug]/setup/website/redirects'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const [redirects, pages] = await Promise.all([
    getKernel().run(commands.redirect.list, {}, actor),
    getKernel().run(commands.page.list, {}, actor),
  ]);
  if (redirects.status !== 'done' || pages.status !== 'done') notFound();

  const t = await getTranslations();
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('site.redirects.title')}</h1>
        <p className="text-muted-foreground">{t('site.redirects.lead')}</p>
      </div>
      <WebsiteTabs slug={slug} current="redirects" />
      <Redirects
        slug={slug}
        redirects={redirects.output.redirects}
        // An address can only lead where a page is public.
        pages={pages.output.pages
          .filter((page) => page.publishedVersion !== null)
          .map((page) => ({ path: page.path, title: page.title }))}
        mayPublish={roleCan(membership.role, 'site:publish')}
      />
    </div>
  );
}
