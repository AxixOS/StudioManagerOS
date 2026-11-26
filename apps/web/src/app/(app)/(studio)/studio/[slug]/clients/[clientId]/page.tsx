import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { isCommandError } from '@studio/core/kernel';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ClientButtons, UndoMerge } from '@/features/clients/client-buttons.tsx';
import { FORM_LABEL } from '@/features/leads/words.ts';
import { ClientThread } from '@/features/messages/client-thread.tsx';
import { EraseClient } from '@/features/reports/erase-client.tsx';
import { onStudioClock } from '@/features/site/studio-clock.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('clients.title') };
}

/** One client: how to reach them, their company, their enquiries, and the merges that can be undone. */
export default async function ClientPage({
  params,
}: PageProps<'/studio/[slug]/clients/[clientId]'>) {
  const { slug, clientId } = await params;
  const { actor, membership } = await requireMember(slug);
  const [found, companies, sources, studio, thread, tasks] = await Promise.all([
    getKernel()
      .run(commands.client.get, { clientId }, actor)
      .catch((error: unknown) => {
        if (isCommandError(error)) return undefined;
        throw error;
      }),
    getKernel().run(commands.company.list, {}, actor),
    getKernel().run(commands.leadSource.list, {}, actor),
    getKernel().run(commands.studio.get, {}, actor),
    roleCan(membership.role, 'messages:read')
      ? getKernel()
          .run(commands.message.thread, { clientId }, actor)
          .catch(() => undefined)
      : undefined,
    roleCan(membership.role, 'tasks:read')
      ? getKernel()
          .run(commands.task.list, { clientId }, actor)
          .catch(() => undefined)
      : undefined,
  ]);
  if (
    found?.status !== 'done' ||
    companies.status !== 'done' ||
    sources.status !== 'done' ||
    studio.status !== 'done'
  ) {
    notFound();
  }

  const t = await getTranslations();
  const locale = await getLocale();
  const { client, leads, merges } = found.output;
  const erased = client.erasedAt !== null;
  // An erased client is not filled in again: their row stays only for the documents that name it.
  const mayEdit = roleCan(membership.role, 'clients:edit') && !erased;
  const mayExport = roleCan(membership.role, 'clients:export');
  const mayErase = roleCan(membership.role, 'clients:erase') && !erased;
  const address = [
    client.street,
    [client.postcode, client.city].filter(Boolean).join(' '),
    client.country,
  ]
    .filter((part) => part !== null && part !== '')
    .join(', ');
  const fact = (label: string, value: ReactNode): ReactNode => (
    <div className="grid gap-1 sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );
  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/clients` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('clients.detail.back')}
      </Link>
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight break-words">{client.name}</h1>
        {client.erasedAt !== null && (
          <p className="text-sm text-muted-foreground">
            {t('reports.client.erased', {
              day: onStudioClock(client.erasedAt, locale, studio.output.timeZone),
            })}
          </p>
        )}
        {client.status === 'inactive' && (
          <p className="text-sm text-muted-foreground">{t('clients.fields.inactive')}</p>
        )}
      </div>
      {mayEdit && (
        <ClientButtons
          slug={slug}
          client={client}
          companies={companies.output.companies}
          sources={sources.output.sources}
        />
      )}
      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-4">
            {client.email !== null &&
              fact(
                t('clients.fields.email'),
                <a className="underline underline-offset-4" href={`mailto:${client.email}`}>
                  {client.email}
                </a>,
              )}
            {client.phone !== null &&
              fact(
                t('clients.fields.phone'),
                <a
                  className="underline underline-offset-4"
                  href={`tel:${client.phone.replace(/[^\d+]/g, '')}`}
                >
                  {client.phone}
                </a>,
              )}
            {address !== '' && fact(t('clients.detail.address'), address)}
            {fact(
              t('clients.fields.company'),
              client.company === null ? (
                t('clients.fields.noCompany')
              ) : (
                <Link
                  className="underline underline-offset-4"
                  href={`/studio/${slug}/clients/companies/${client.company.id}` as Route}
                >
                  {client.company.name}
                </Link>
              ),
            )}
            {fact(t('clients.fields.source'), client.source?.name ?? t('clients.fields.noSource'))}
            {client.notes !== null &&
              fact(
                t('clients.fields.notes'),
                <span className="whitespace-pre-wrap">{client.notes}</span>,
              )}
          </dl>
        </CardContent>
      </Card>
      <section aria-labelledby="client-enquiries" className="grid gap-3">
        <h2 id="client-enquiries" className="text-lg font-semibold">
          {t('clients.detail.enquiries')}
        </h2>
        {leads.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('clients.detail.noEnquiries')}</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {leads.map((lead) => (
              <li key={lead.id}>
                <Link
                  href={`/studio/${slug}/leads/${lead.id}` as Route}
                  className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted"
                >
                  <span className="font-medium">{t(FORM_LABEL[lead.form])}</span>
                  {lead.pagePath !== null && (
                    <span className="text-sm text-muted-foreground">{lead.pagePath}</span>
                  )}
                  <time dateTime={lead.createdAt} className="text-sm text-muted-foreground">
                    {onStudioClock(lead.createdAt, locale, studio.output.timeZone)}
                  </time>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {thread?.status === 'done' && (
        <ClientThread
          messages={thread.output.messages}
          tasks={tasks?.status === 'done' ? tasks.output.tasks : null}
          locale={locale}
          timeZone={studio.output.timeZone}
        />
      )}
      {mayEdit && merges.length > 0 && (
        <section aria-labelledby="client-merges" className="grid gap-3">
          <h2 id="client-merges" className="text-lg font-semibold">
            {t('clients.detail.merges')}
          </h2>
          <ul className="grid gap-2">
            {merges.map((merge) => (
              <li key={merge.id}>
                <UndoMerge slug={slug} mergeId={merge.id} name={merge.mergedName} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {(mayExport || mayErase) && (
        <section aria-labelledby="client-data" className="grid gap-3">
          <h2 id="client-data" className="text-lg font-semibold">
            {t('reports.client.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('reports.client.help')}</p>
          <div className="flex flex-wrap items-center gap-3">
            {mayExport && (
              <a
                href={`/studio/${slug}/clients/${client.id}/export`}
                className="inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
              >
                {t('reports.client.download')}
              </a>
            )}
            {mayErase && <EraseClient slug={slug} clientId={client.id} />}
          </div>
        </section>
      )}
    </div>
  );
}
