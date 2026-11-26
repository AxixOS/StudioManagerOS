import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ServiceList } from '@/features/offer/service-list.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('offer.title') };
}

/**
 * What a studio offers and what it costs: the studio's one price list. It
 * starts empty, or with what was read from the studio's old website, where a
 * price is only ever one the website stated.
 */
export default async function ServicesPage({ params }: PageProps<'/studio/[slug]/setup/services'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const [list, sources] = await Promise.all([
    getKernel().run(commands.service.list, {}, actor),
    getKernel().run(commands.leadSource.list, {}, actor),
  ]);
  if (list.status !== 'done' || sources.status !== 'done') notFound();

  const t = await getTranslations();
  const { services, removed, currency } = list.output;
  const unchecked = services.filter((service) => service.fromOldSite).length;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('offer.heading')}</h1>
        <p className="text-muted-foreground">{t('offer.intro', { studio: membership.name })}</p>
      </div>

      {unchecked > 0 && (
        <p role="status" className="rounded-md border bg-muted p-4 text-sm">
          {t('offer.fromSite.notice', { count: unchecked })}
        </p>
      )}

      <Card aria-labelledby="services-heading">
        <CardHeader>
          <CardTitle id="services-heading">{t('offer.list.heading')}</CardTitle>
        </CardHeader>
        <CardContent>
          <ServiceList
            slug={slug}
            services={services}
            removed={removed}
            currency={currency}
            mayEdit={roleCan(membership.role, 'offer:edit')}
          />
        </CardContent>
      </Card>

      {sources.output.sources.length > 0 && (
        <Card aria-labelledby="sources-heading">
          <CardHeader>
            <CardTitle id="sources-heading">{t('offer.sources.heading')}</CardTitle>
            <CardDescription>{t('offer.sources.intro')}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-wrap gap-2 text-sm">
              {sources.output.sources.map((source) => (
                <li key={source.id} className="rounded-full border bg-muted px-3 py-1">
                  {source.name}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
