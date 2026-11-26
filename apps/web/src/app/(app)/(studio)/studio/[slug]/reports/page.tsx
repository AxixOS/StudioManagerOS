import { commands } from '@studio/core';
import { formatMoney } from '@studio/core/money';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { periodFrom, todayOn } from '@/features/reports/period.ts';
import { PeriodPicker } from '@/features/reports/period-picker.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('reports.page.title') };
}

/**
 * The studio's figures for a period (ADR 0060): each one has a single
 * definition, written under it, so the same word never means two numbers.
 */
export default async function ReportsPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/reports'>) {
  const { slug } = await params;
  const { actor } = await requireMember(slug);
  const kernel = getKernel();
  const studio = await kernel.run(commands.studio.get, {}, actor);
  if (studio.status !== 'done') notFound();
  const today = todayOn(studio.output.timeZone);
  const period = periodFrom(await searchParams, today);
  const report = await kernel.run(commands.report.overview, period, actor);
  if (report.status !== 'done') notFound();
  const figures = report.output;
  const t = await getTranslations();
  const locale = await getLocale();
  const money = (minor: number) =>
    formatMoney(minor, figures.currency, locale, { cents: 'always' });
  const share = (bp: number | null) =>
    bp === null
      ? t('reports.figures.none')
      : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
          bp / 10_000,
        );
  const tiles = [
    {
      key: 'invoiced',
      value: money(figures.invoicedMinor),
      help: t('reports.figures.invoicedHelp'),
      label: t('reports.figures.invoiced'),
    },
    {
      key: 'received',
      value: money(figures.receivedMinor),
      help: t('reports.figures.receivedHelp'),
      label: t('reports.figures.received'),
    },
    {
      key: 'open',
      value: money(figures.openMinor),
      help: t('reports.figures.openHelp'),
      label: t('reports.figures.open'),
    },
    {
      key: 'enquiries',
      value: String(figures.enquiries),
      help: t('reports.figures.enquiriesHelp'),
      label: t('reports.figures.enquiries'),
    },
    {
      key: 'conversion',
      value: share(figures.conversionBp),
      help: t('reports.figures.conversionHelp'),
      label: t('reports.figures.conversion'),
    },
    {
      key: 'bookings',
      value: String(figures.bookings),
      help: t('reports.figures.bookingsHelp'),
      label: t('reports.figures.bookings'),
    },
  ];
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('reports.page.title')}</h1>
        <p className="text-muted-foreground">{t('reports.page.intro')}</p>
      </div>
      <PeriodPicker path={`/studio/${slug}/reports`} period={period} today={today} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((tile) => (
          <Card key={tile.key} data-figure={tile.key}>
            <CardContent className="pt-6">
              <dl className="grid gap-1">
                <dt className="text-sm text-muted-foreground">{tile.label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{tile.value}</dd>
                <dd className="text-xs text-muted-foreground">{tile.help}</dd>
              </dl>
            </CardContent>
          </Card>
        ))}
      </div>
      <section aria-labelledby="report-sources" className="grid gap-3">
        <h2 id="report-sources" className="text-lg font-semibold">
          {t('reports.sources.title')}
        </h2>
        {figures.sources.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('reports.sources.empty')}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    {t('reports.sources.source')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    {t('reports.sources.enquiries')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    {t('reports.sources.converted')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    {t('reports.sources.conversion')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {figures.sources.map((row) => (
                  <tr key={row.name ?? ''}>
                    <td className="px-4 py-2">{row.name ?? t('reports.sources.noSource')}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{row.enquiries}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{row.converted}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{share(row.conversionBp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="report-clients" className="grid gap-3">
        <h2 id="report-clients" className="text-lg font-semibold">
          {t('reports.clients.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('reports.clients.help')}</p>
        {figures.topClients.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('reports.clients.empty')}</p>
        ) : (
          <ol className="divide-y rounded-md border">
            {figures.topClients.map((client) => (
              <li
                key={client.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <Link
                  href={`/studio/${slug}/clients/${client.id}` as Route}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {client.name}
                </Link>
                <span className="tabular-nums text-muted-foreground">
                  {t('reports.clients.paid', {
                    amount: money(client.paidMinor),
                    count: client.invoices,
                  })}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
