import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { BMD_ACCOUNTS } from '@studio/core/reports';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { periodFrom, todayOn } from '@/features/reports/period.ts';
import { PeriodPicker } from '@/features/reports/period-picker.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('reports.accounting.title') };
}

/**
 * The accounting export (ADR 0060): the invoices and credit notes issued in a
 * period, as a plain CSV or as BMD postings for the accountant. The accounts
 * are defaults until the studio's accountant has confirmed them (⚖).
 */
export default async function AccountingPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/accounting'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  if (!roleCan(membership.role, 'reports:export')) notFound();
  const studio = await getKernel().run(commands.studio.get, {}, actor);
  if (studio.status !== 'done') notFound();
  const today = todayOn(studio.output.timeZone);
  const period = periodFrom(await searchParams, today);
  const t = await getTranslations();
  const download = (format: 'csv' | 'bmd') =>
    `/studio/${slug}/accounting/export?from=${period.from}&to=${period.to}&format=${format}`;
  const accounts = [
    { label: t('reports.accounting.clients'), value: BMD_ACCOUNTS.clients },
    ...Object.entries(BMD_ACCOUNTS.revenueByRate).map(([rateBp, account]) => ({
      label: t('reports.accounting.revenue', { rate: Number(rateBp) / 100 }),
      value: account,
    })),
    { label: t('reports.accounting.otherRate'), value: BMD_ACCOUNTS.otherRate },
  ];
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('reports.accounting.title')}</h1>
        <p className="text-muted-foreground">{t('reports.accounting.intro')}</p>
      </div>
      <PeriodPicker path={`/studio/${slug}/accounting`} period={period} today={today} />
      <div className="flex flex-wrap gap-3">
        {/* Plain links: the browser downloads the file the route writes. */}
        <a
          href={download('bmd')}
          className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          {t('reports.accounting.bmd')}
        </a>
        <a
          href={download('csv')}
          className="inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
        >
          {t('reports.accounting.csv')}
        </a>
      </div>
      <Card>
        <CardContent className="grid gap-3 pt-6">
          <h2 className="font-semibold">{t('reports.accounting.accounts')}</h2>
          <p className="text-sm text-muted-foreground">{t('reports.accounting.draft')}</p>
          <dl className="grid gap-2 text-sm">
            {accounts.map((row) => (
              <div key={row.label} className="grid gap-1 sm:grid-cols-[16rem_1fr] sm:gap-4">
                <dt className="text-muted-foreground">{row.label}</dt>
                <dd className="tabular-nums">{row.value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
