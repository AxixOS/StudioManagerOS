import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Button } from '@studio/ui/button';
import { Card, CardContent } from '@studio/ui/card';
import { Input } from '@studio/ui/form';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AddClient, RestoreClient } from '@/features/clients/client-buttons.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('clients.title') };
}

/** The studio's clients, newest first, or those a search finds (ADR 0046). */
export default async function ClientsPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/clients'>) {
  const { slug } = await params;
  const asked = (await searchParams).q;
  const search = typeof asked === 'string' ? asked.trim().slice(0, 100) : '';
  const { actor, membership } = await requireMember(slug);
  const [list, companies, sources] = await Promise.all([
    getKernel().run(commands.client.list, search === '' ? {} : { search }, actor),
    getKernel().run(commands.company.list, {}, actor),
    getKernel().run(commands.leadSource.list, {}, actor),
  ]);
  if (list.status !== 'done' || companies.status !== 'done' || sources.status !== 'done')
    notFound();

  const t = await getTranslations();
  const { clients, removed } = list.output;
  const base = `/studio/${slug}/clients`;
  const mayEdit = roleCan(membership.role, 'clients:edit');
  const mayImport = roleCan(membership.role, 'clients:import');
  const link = 'rounded-full border px-4 py-2 text-sm font-medium hover:bg-muted';
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('clients.heading')}</h1>
        <p className="text-muted-foreground">{t('clients.intro', { studio: membership.name })}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {mayEdit && (
          <AddClient
            slug={slug}
            companies={companies.output.companies}
            sources={sources.output.sources}
          />
        )}
        <Link href={`${base}/companies` as Route} className={link}>
          {t('clients.links.companies')}
        </Link>
        <Link href={`${base}/duplicates` as Route} className={link}>
          {t('clients.links.duplicates')}
        </Link>
        {mayImport && (
          <Link href={`${base}/import` as Route} className={link}>
            {t('clients.links.import')}
          </Link>
        )}
      </div>
      {/* A plain form: the search is part of the address, so it can be kept and shared. */}
      <form role="search" action={base} className="flex flex-wrap gap-2">
        <label htmlFor="client-search" className="sr-only">
          {t('clients.search.label')}
        </label>
        <Input
          id="client-search"
          name="q"
          type="search"
          defaultValue={search}
          className="min-w-0 flex-1 sm:max-w-sm"
        />
        <Button type="submit" variant="outline">
          {t('clients.search.submit')}
        </Button>
        {search !== '' && (
          <Link href={base as Route} className="self-center text-sm underline underline-offset-4">
            {t('clients.search.clear')}
          </Link>
        )}
      </form>
      <Card>
        <CardContent className="p-0">
          {clients.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              {search === '' ? t('clients.empty') : t('clients.nothingFound', { search })}
            </p>
          ) : (
            <ul className="divide-y">
              {clients.map((client) => (
                <li key={client.id}>
                  <Link
                    href={`${base}/${client.id}` as Route}
                    className="grid min-w-0 gap-1 px-6 py-4 hover:bg-muted sm:grid-cols-[1fr_auto] sm:gap-4"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{client.name}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {[client.email, client.phone].filter((part) => part !== null).join(' · ')}
                      </span>
                    </span>
                    <span className="truncate text-sm text-muted-foreground sm:text-right">
                      {[client.company?.name, client.city]
                        .filter((part) => part != null)
                        .join(' · ')}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {mayEdit && removed.length > 0 && (
        <section aria-labelledby="removed-clients" className="grid gap-3">
          <h2 id="removed-clients" className="text-lg font-semibold">
            {t('clients.removed.heading')}
          </h2>
          <ul className="grid gap-2">
            {removed.map((client) => (
              <li key={client.id} className="flex min-w-0 flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1 truncate">{client.name}</span>
                <RestoreClient slug={slug} client={client} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
