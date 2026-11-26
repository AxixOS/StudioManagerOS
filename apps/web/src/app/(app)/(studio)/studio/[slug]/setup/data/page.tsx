import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import type { Metadata, Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { StudioExport } from '@/features/reports/studio-export.tsx';
import { onStudioClock } from '@/features/site/studio-clock.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('reports.data.pageTitle') };
}

/**
 * All of the studio's data, for its owner (ADR 0060): asked for by a proposal,
 * written by a job, and downloadable for a week. The page waits for the job
 * by being opened again; it reads no file itself.
 */
export default async function StudioDataPage({ params }: PageProps<'/studio/[slug]/setup/data'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  if (!roleCan(membership.role, 'studio:export')) notFound();
  const kernel = getKernel();
  const [listed, studio] = await Promise.all([
    kernel.run(commands.studio.exports, {}, actor),
    kernel.run(commands.studio.get, {}, actor),
  ]);
  if (listed.status !== 'done' || studio.status !== 'done') notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const when = (iso: string) => onStudioClock(iso, locale, studio.output.timeZone);
  const size = (bytes: number) =>
    new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: 'kilobyte',
      maximumFractionDigits: 0,
    }).format(Math.max(1, Math.round(bytes / 1024)));
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('reports.data.pageTitle')}</h1>
        <p className="text-muted-foreground">{t('reports.data.intro')}</p>
      </div>
      <StudioExport slug={slug} />
      <section aria-labelledby="studio-exports" className="grid gap-3">
        <h2 id="studio-exports" className="text-lg font-semibold">
          {t('reports.data.list')}
        </h2>
        {listed.output.exports.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('reports.data.empty')}</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {listed.output.exports.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <span className="min-w-0">
                  <time dateTime={row.createdAt}>{when(row.createdAt)}</time>
                  {' · '}
                  {row.status === 'building'
                    ? t('reports.data.building')
                    : row.status === 'failed'
                      ? t('reports.data.failed')
                      : row.downloadable && row.expiresAt !== null
                        ? t('reports.data.until', { day: when(row.expiresAt) })
                        : t('reports.data.expired')}
                </span>
                {row.downloadable && row.byteSize !== null && (
                  <a
                    href={`/studio/${slug}/setup/data/${row.id}` as Route}
                    className="font-medium underline underline-offset-4"
                  >
                    {t('reports.data.download', { size: size(row.byteSize) })}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
