import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AddCompany } from '@/features/clients/company-buttons.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('clients.companies.title') };
}

/** The firms the studio works for, each with how many of its clients belong to it (ADR 0046). */
export default async function CompaniesPage({
  params,
}: PageProps<'/studio/[slug]/clients/companies'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const result = await getKernel().run(commands.company.list, {}, actor);
  if (result.status !== 'done') notFound();
  const t = await getTranslations();
  const { companies } = result.output;
  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/clients` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('clients.detail.back')}
      </Link>
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('clients.companies.heading')}</h1>
        <p className="text-muted-foreground">{t('clients.companies.intro')}</p>
      </div>
      {roleCan(membership.role, 'clients:edit') && (
        <div>
          <AddCompany slug={slug} />
        </div>
      )}
      <Card>
        <CardContent className="p-0">
          {companies.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t('clients.companies.empty')}</p>
          ) : (
            <ul className="divide-y">
              {companies.map((company) => (
                <li key={company.id}>
                  <Link
                    href={`/studio/${slug}/clients/companies/${company.id}` as Route}
                    className="grid min-w-0 gap-1 px-6 py-4 hover:bg-muted sm:grid-cols-[1fr_auto] sm:gap-4"
                  >
                    <span className="min-w-0 truncate font-medium">{company.name}</span>
                    <span className="text-sm text-muted-foreground sm:text-right">
                      {t('clients.companies.people', { count: company.people })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
