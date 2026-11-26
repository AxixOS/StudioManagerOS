import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { isCommandError } from '@studio/core/kernel';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { BookAsked } from '@/features/leads/book-asked.tsx';
import { LeadActions } from '@/features/leads/lead-actions.tsx';
import { FORM_LABEL } from '@/features/leads/words.ts';
import { onStudioClock } from '@/features/site/studio-clock.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('leads.title') };
}

/** One enquiry: who wrote, how and from where, what they wrote, and what became of it. */
export default async function LeadPage({ params }: PageProps<'/studio/[slug]/leads/[leadId]'>) {
  const { slug, leadId } = await params;
  const { actor, membership } = await requireMember(slug);
  const [found, studio] = await Promise.all([
    getKernel()
      .run(commands.lead.get, { leadId }, actor)
      .catch((error: unknown) => {
        if (isCommandError(error)) return undefined;
        throw error;
      }),
    getKernel().run(commands.studio.get, {}, actor),
  ]);
  if (found?.status !== 'done' || studio.status !== 'done') notFound();

  const t = await getTranslations();
  const locale = await getLocale();
  const lead = found.output;
  const tags = Object.entries(lead.campaign ?? {}).map(([tag, value]) => `utm_${tag}=${value}`);
  const fact = (label: string, value: ReactNode): ReactNode => (
    <div className="grid gap-1 sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );
  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/leads` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('leads.detail.back')}
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight break-words">{lead.name}</h1>
      {lead.suspect && (
        <p role="note" className="rounded-md border bg-muted p-4 text-sm">
          {t('leads.detail.suspect')}
        </p>
      )}
      {lead.client !== null && (
        <p className="rounded-md border p-4">
          {t('leads.detail.client', { name: lead.client.name })}{' '}
          <Link
            href={`/studio/${slug}/clients/${lead.client.id}` as Route}
            className="font-medium underline underline-offset-4"
          >
            {t('leads.detail.openClient')}
          </Link>
        </p>
      )}
      <LeadActions
        slug={slug}
        lead={lead}
        mayEdit={roleCan(membership.role, 'leads:edit')}
        mayConvert={roleCan(membership.role, 'clients:edit')}
      />
      {lead.requestedStart !== null &&
        lead.status !== 'converted' &&
        roleCan(membership.role, 'booking:edit') && (
          <BookAsked slug={slug} leadId={lead.id} timeZone={studio.output.timeZone} />
        )}
      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-4">
            {fact(
              t('leads.detail.email'),
              <a className="underline underline-offset-4" href={`mailto:${lead.email}`}>
                {lead.email}
              </a>,
            )}
            {lead.phone !== null &&
              fact(
                t('leads.detail.phone'),
                <a
                  className="underline underline-offset-4"
                  href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}
                >
                  {lead.phone}
                </a>,
              )}
            {lead.companyName !== null && fact(t('leads.detail.company'), lead.companyName)}
            {fact(t('leads.detail.form'), t(FORM_LABEL[lead.form]))}
            {lead.pagePath !== null && fact(t('leads.detail.page'), lead.pagePath)}
            {fact(t('leads.detail.source'), lead.source?.name ?? t('leads.detail.noSource'))}
            {tags.length > 0 && fact(t('leads.detail.campaign'), tags.join(' · '))}
            {lead.requestedStart !== null
              ? fact(
                  t('leads.detail.requested'),
                  <time dateTime={lead.requestedStart}>
                    {onStudioClock(lead.requestedStart, locale, studio.output.timeZone)}
                  </time>,
                )
              : lead.preferredDate !== null &&
                fact(t('leads.detail.preferredDate'), lead.preferredDate)}
            {fact(
              t('leads.detail.received'),
              <time dateTime={lead.createdAt}>
                {onStudioClock(lead.createdAt, locale, studio.output.timeZone)}
              </time>,
            )}
          </dl>
        </CardContent>
      </Card>
      <Card aria-labelledby="lead-message">
        <CardContent className="grid gap-3 pt-6">
          <h2 id="lead-message" className="text-lg font-semibold">
            {t('leads.detail.message')}
          </h2>
          {/* What a visitor typed, as text: nothing a stranger writes becomes markup. */}
          <p className="whitespace-pre-wrap break-words">
            {lead.message ?? t('leads.detail.noMessage')}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
