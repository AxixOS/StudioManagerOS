import { Button } from '@studio/ui/button';
import { Input, Label } from '@studio/ui/form';
import type { Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { presets, type Period } from './period.ts';

/**
 * The period of a report: two days and the quick choices. A plain form that
 * asks for the page again with the period in its address, so a report can
 * be bookmarked and needs no script.
 */
export async function PeriodPicker({
  path,
  period,
  today,
}: {
  /** The page's own address. */
  path: string;
  period: Period;
  today: string;
}) {
  const t = await getTranslations();
  return (
    <div className="grid gap-3">
      <form method="get" action={path} className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <Label htmlFor="period-from">{t('reports.period.from')}</Label>
          <Input id="period-from" name="from" type="date" required defaultValue={period.from} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="period-to">{t('reports.period.to')}</Label>
          <Input id="period-to" name="to" type="date" required defaultValue={period.to} />
        </div>
        <Button type="submit" variant="outline">
          {t('reports.period.show')}
        </Button>
      </form>
      <nav
        aria-label={t('reports.period.quick')}
        className="flex flex-wrap gap-x-4 gap-y-1 text-sm"
      >
        {presets(today).map(({ key, period: preset }) => (
          <Link
            key={key}
            href={`${path}?from=${preset.from}&to=${preset.to}` as Route}
            className="underline underline-offset-4"
            aria-current={
              preset.from === period.from && preset.to === period.to ? 'page' : undefined
            }
          >
            {key === 'thisMonth'
              ? t('reports.period.thisMonth')
              : key === 'lastMonth'
                ? t('reports.period.lastMonth')
                : t('reports.period.thisYear')}
          </Link>
        ))}
      </nav>
    </div>
  );
}
