import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NewContract } from '@/features/contracts/new-contract.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('contracts.page.title') };
}

/** The studio's contracts, and a new one for a client (ADR 0058). */
export default async function ContractsPage({ params }: PageProps<'/studio/[slug]/contracts'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();
  const mayEdit = roleCan(membership.role, 'contracts:edit');
  const [listed, templates, clients] = await Promise.all([
    kernel.run(commands.contract.list, {}, actor),
    kernel.run(commands.contract.templates, {}, actor),
    mayEdit ? kernel.run(commands.client.list, {}, actor) : undefined,
  ]);
  if (listed.status !== 'done' || templates.status !== 'done') notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('contracts.page.heading')}</h1>
        <p className="text-muted-foreground">{t('contracts.page.intro')}</p>
        <p className="flex flex-wrap gap-4 text-sm">
          <Link href={`/studio/${slug}/contracts/templates`} className="font-medium underline">
            {t('contracts.page.templates')}
          </Link>
          <Link href={`/studio/${slug}/questionnaires`} className="font-medium underline">
            {t('contracts.page.questionnaires')}
          </Link>
        </p>
      </div>
      {mayEdit && clients?.status === 'done' && (
        <NewContract
          slug={slug}
          clients={clients.output.clients.map((client) => ({
            id: client.id,
            name: client.name,
            email: client.email,
          }))}
          templates={templates.output.templates.map((template) => ({
            id: template.id,
            name: template.name,
          }))}
        />
      )}
      <Card>
        <CardContent className="pt-6">
          {listed.output.contracts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('contracts.page.none')}</p>
          ) : (
            <ul className="grid gap-2">
              {listed.output.contracts.map((contract) => (
                <li key={contract.id} className="rounded-lg border p-3 text-sm">
                  <Link
                    href={`/studio/${slug}/contracts/${contract.id}`}
                    className="font-medium underline"
                  >
                    {contract.title}
                  </Link>
                  {' · '}
                  {contract.client.name}
                  {' · '}
                  {t(`contracts.status.${contract.status}`)}
                  {contract.sentAt !== null &&
                    ` · ${t('contracts.page.sent', { day: day(contract.sentAt) })}`}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
