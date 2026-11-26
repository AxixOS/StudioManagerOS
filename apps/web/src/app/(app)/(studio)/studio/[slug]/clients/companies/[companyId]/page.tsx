import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { isCommandError } from '@studio/core/kernel';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CompanyButtons } from '@/features/clients/company-buttons.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('clients.companies.title') };
}

/** One company: its VAT number, how to reach it, and the clients who belong to it. */
export default async function CompanyPage({
  params,
}: PageProps<'/studio/[slug]/clients/companies/[companyId]'>) {
  const { slug, companyId } = await params;
  const { actor, membership } = await requireMember(slug);
  const found = await getKernel()
    .run(commands.company.get, { companyId }, actor)
    .catch((error: unknown) => {
      if (isCommandError(error)) return undefined;
      throw error;
    });
  if (found?.status !== 'done' || found.output.company.removedAt !== null) notFound();
  const t = await getTranslations();
  const { company, people } = found.output;
  const lines = [
    company.vatId === null ? null : `${t('clients.companies.vatId')}: ${company.vatId}`,
    [company.email, company.phone].filter(Boolean).join(' · '),
    [company.street, [company.postcode, company.city].filter(Boolean).join(' '), company.country]
      .filter(Boolean)
      .join(', '),
  ].filter((line): line is string => line !== null && line !== '');
  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/clients/companies` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('clients.companies.back')}
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight break-words">{company.name}</h1>
      {roleCan(membership.role, 'clients:edit') && <CompanyButtons slug={slug} company={company} />}
      {lines.length > 0 && (
        <Card>
          <CardContent className="grid gap-2 pt-6">
            {lines.map((line) => (
              <p key={line} className="break-words">
                {line}
              </p>
            ))}
            {company.notes !== null && (
              <p className="whitespace-pre-wrap text-muted-foreground">{company.notes}</p>
            )}
          </CardContent>
        </Card>
      )}
      <section aria-labelledby="company-people" className="grid gap-3">
        <h2 id="company-people" className="text-lg font-semibold">
          {t('clients.companies.peopleHeading')}
        </h2>
        {people.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('clients.companies.noPeople')}</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {people.map((person) => (
              <li key={person.id}>
                <Link
                  href={`/studio/${slug}/clients/${person.id}` as Route}
                  className="block truncate px-4 py-3 font-medium hover:bg-muted"
                >
                  {person.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
