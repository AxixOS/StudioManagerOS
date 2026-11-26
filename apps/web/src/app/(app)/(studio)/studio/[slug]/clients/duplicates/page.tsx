import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import type { DuplicateReason } from '@studio/core/clients';
import { Card, CardContent, CardHeader, CardTitle } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MergeButton } from '@/features/clients/merge-button.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('clients.duplicates.title') };
}

const REASON_LABEL = {
  'same-email': 'clients.duplicates.reasons.sameEmail',
  'same-phone': 'clients.duplicates.reasons.samePhone',
  'same-name-and-town': 'clients.duplicates.reasons.sameNameAndTown',
  'same-surname-and-street': 'clients.duplicates.reasons.sameSurnameAndStreet',
  'similar-name-same-town': 'clients.duplicates.reasons.similarNameSameTown',
} as const satisfies Record<DuplicateReason, string>;

/**
 * Clients who are probably one person (ADR 0046), the most certain first, each
 * group with the one to keep at its head. Merging is one press and offers Undo.
 */
export default async function DuplicatesPage({
  params,
}: PageProps<'/studio/[slug]/clients/duplicates'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const result = await getKernel().run(commands.client.duplicates, {}, actor);
  if (result.status !== 'done') notFound();
  const t = await getTranslations();
  const mayEdit = roleCan(membership.role, 'clients:edit');
  const { groups } = result.output;
  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/clients` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('clients.detail.back')}
      </Link>
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('clients.duplicates.heading')}</h1>
        <p className="text-muted-foreground">{t('clients.duplicates.intro')}</p>
      </div>
      {groups.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('clients.duplicates.empty')}</p>
      )}
      {groups.map((group) => {
        const [keep, ...others] = group.clients;
        if (keep === undefined) return null;
        return (
          <Card key={keep.id}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-baseline gap-x-3 text-base">
                <span>{group.reasons.map((reason) => t(REASON_LABEL[reason])).join(' · ')}</span>
                <span className="text-sm font-normal text-muted-foreground">
                  {t('clients.duplicates.score', { score: group.score })}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y rounded-md border">
                {[keep, ...others].map((client, index) => (
                  <li
                    key={client.id}
                    className="flex min-w-0 flex-wrap items-center gap-3 px-4 py-3"
                  >
                    <span className="min-w-0 flex-1">
                      <Link
                        href={`/studio/${slug}/clients/${client.id}` as Route}
                        className="block truncate font-medium underline-offset-4 hover:underline"
                      >
                        {client.name}
                      </Link>
                      <span className="block truncate text-sm text-muted-foreground">
                        {[client.email, client.phone, client.city]
                          .filter((part) => part !== null)
                          .join(' · ')}
                        {' · '}
                        {t('clients.duplicates.enquiries', { count: client.enquiries })}
                      </span>
                    </span>
                    {index === 0 ? (
                      <span className="rounded-full bg-muted px-3 py-1 text-sm">
                        {t('clients.duplicates.keep')}
                      </span>
                    ) : (
                      mayEdit && <MergeButton slug={slug} survivor={keep} merged={client} />
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
