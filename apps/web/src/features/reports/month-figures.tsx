import { commands } from '@studio/core';
import type { UserActor } from '@studio/core/kernel';
import { formatMoney } from '@studio/core/money';
import { Card, CardContent } from '@studio/ui/card';
import type { Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { getKernel } from '@/server/kernel.ts';
import { presets, todayOn } from './period.ts';

/**
 * This month on the dashboard (ADR 0060): four of the report's figures, from
 * the same command and the same definitions, never counted a second way.
 */
export async function MonthFigures({ slug, actor }: { slug: string; actor: UserActor }) {
  const kernel = getKernel();
  const studio = await kernel.run(commands.studio.get, {}, actor);
  if (studio.status !== 'done') return null;
  const [thisMonth] = presets(todayOn(studio.output.timeZone));
  if (thisMonth === undefined) return null;
  const report = await kernel.run(commands.report.overview, thisMonth.period, actor);
  if (report.status !== 'done') return null;
  const figures = report.output;
  const t = await getTranslations();
  const locale = await getLocale();
  const money = (minor: number) =>
    formatMoney(minor, figures.currency, locale, { cents: 'always' });
  const tiles = [
    { key: 'received', label: t('reports.figures.received'), value: money(figures.receivedMinor) },
    { key: 'open', label: t('reports.figures.open'), value: money(figures.openMinor) },
    { key: 'enquiries', label: t('reports.figures.enquiries'), value: String(figures.enquiries) },
    { key: 'bookings', label: t('reports.figures.bookings'), value: String(figures.bookings) },
  ];
  return (
    <section aria-labelledby="month-figures" className="grid gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="month-figures" className="text-lg font-semibold">
          {t('reports.dashboard.title')}
        </h2>
        <Link
          href={`/studio/${slug}/reports` as Route}
          className="text-sm underline underline-offset-4"
        >
          {t('reports.dashboard.all')}
        </Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((tile) => (
          <Card key={tile.key} data-figure={tile.key}>
            <CardContent className="pt-6">
              <dl className="grid gap-1">
                <dt className="text-sm text-muted-foreground">{tile.label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{tile.value}</dd>
              </dl>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
