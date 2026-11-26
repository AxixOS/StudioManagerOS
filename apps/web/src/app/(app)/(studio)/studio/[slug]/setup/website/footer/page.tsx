import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { LOCALES } from '@studio/core/settings';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { FooterSettings } from '@/features/site/footer.tsx';
import { WebsiteTabs } from '@/features/site/website-tabs.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('site.footer.title') };
}

/**
 * What the foot of every page of the site says besides its legal links: the
 * studio's address, opening hours and links, in each language its site has (ADR 0062).
 */
export default async function FooterPage({
  params,
}: PageProps<'/studio/[slug]/setup/website/footer'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const [footer, pages] = await Promise.all([
    getKernel().run(commands.site.footer, {}, actor),
    getKernel().run(commands.page.list, {}, actor),
  ]);
  if (footer.status !== 'done' || pages.status !== 'done') notFound();

  const t = await getTranslations();
  const present = new Set(pages.output.pages.map((page) => page.locale));
  // A site without pages yet is written in its studio's languages all the same.
  const locales = LOCALES.filter((locale) => present.size === 0 || present.has(locale));
  const links = pages.output.pages
    .filter((page) => page.kind !== 'post')
    .map((page) => ({ path: page.path, title: page.title }));
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('site.footer.title')}</h1>
        <p className="text-muted-foreground">{t('site.footer.lead')}</p>
      </div>
      <WebsiteTabs slug={slug} current="footer" />
      <FooterSettings
        slug={slug}
        footer={footer.output.footer}
        locales={locales}
        links={links}
        mayPublish={roleCan(membership.role, 'site:publish')}
      />
    </div>
  );
}
