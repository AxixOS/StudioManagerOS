import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AddLead } from '@/features/leads/add-lead.tsx';
import {
  FORM_LABEL,
  isLeadView,
  LEAD_VIEWS,
  VIEW_EMPTY,
  VIEW_LABEL,
} from '@/features/leads/words.ts';
import { onStudioClock } from '@/features/site/studio-clock.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('leads.title') };
}

/**
 * The studio's enquiries, one list per stage: new, contacted, became clients,
 * suspected spam, archived (ADR 0045). Each enquiry opens on its own page.
 */
export default async function LeadsPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/leads'>) {
  const { slug } = await params;
  const asked = (await searchParams).view;
  const view = isLeadView(asked) ? asked : 'new';
  const { actor, membership } = await requireMember(slug);
  const [result, studio, sources] = await Promise.all([
    getKernel().run(commands.lead.list, { view }, actor),
    getKernel().run(commands.studio.get, {}, actor),
    getKernel().run(commands.leadSource.list, {}, actor),
  ]);
  if (result.status !== 'done' || studio.status !== 'done' || sources.status !== 'done') {
    notFound();
  }

  const t = await getTranslations();
  const locale = await getLocale();
  const { timeZone } = studio.output;
  const { leads, counts } = result.output;
  const base = `/studio/${slug}/leads`;
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('leads.heading')}</h1>
        <p className="text-muted-foreground">{t('leads.intro', { studio: membership.name })}</p>
      </div>
      <nav aria-label={t('leads.views.label')} className="flex flex-wrap gap-2">
        {LEAD_VIEWS.map((each) => (
          <Link
            key={each}
            href={`${base}?view=${each}` as Route}
            aria-current={each === view ? 'page' : undefined}
            className="rounded-full border px-4 py-2 text-sm font-medium hover:bg-muted aria-[current=page]:bg-foreground aria-[current=page]:text-background"
          >
            {t(VIEW_LABEL[each])} <span className="tabular-nums">({counts[each]})</span>
          </Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {roleCan(membership.role, 'leads:edit') && (
          <AddLead slug={slug} sources={sources.output.sources} />
        )}
        <Link
          href={`${base}/sources` as Route}
          className="text-sm text-muted-foreground underline underline-offset-4"
        >
          {t('leads.sources.link')}
        </Link>
        <Link
          href={`${base}/blocked` as Route}
          className="text-sm text-muted-foreground underline underline-offset-4"
        >
          {t('leads.blocked.link')}
        </Link>
      </div>
      {view === 'suspect' && leads.length > 0 && (
        <p role="note" className="rounded-md border bg-muted p-4 text-sm">
          {t('leads.suspectNote')}
        </p>
      )}
      <Card>
        <CardContent className="p-0">
          {leads.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t(VIEW_EMPTY[view])}</p>
          ) : (
            <ul className="divide-y">
              {leads.map((lead) => (
                <li key={lead.id}>
                  <Link
                    href={`${base}/${lead.id}` as Route}
                    className="grid min-w-0 gap-1 px-6 py-4 hover:bg-muted sm:grid-cols-[1fr_auto] sm:gap-4"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{lead.name}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {lead.companyName === null
                          ? lead.email
                          : `${lead.email} · ${lead.companyName}`}
                      </span>
                    </span>
                    <span className="text-sm text-muted-foreground sm:text-right">
                      {t(FORM_LABEL[lead.form])}
                      {lead.pagePath !== null && ` ${t('leads.onPage', { page: lead.pagePath })}`}
                      <br />
                      <time dateTime={lead.createdAt}>
                        {onStudioClock(lead.createdAt, locale, timeZone)}
                      </time>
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
