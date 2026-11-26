import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { IMPORT_KINDS, type KindReport } from '@studio/core/migration';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ImportButton, SurveyButton } from '@/features/migration/controls.tsx';
import { DraftActions } from '@/features/onboarding/draft-actions.tsx';
import { LookAgain } from '@/features/onboarding/look-again.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('migration.title') };
}

/**
 * A move from the old system (ADR 0062), for the studio's owner: count what
 * the old database and the content pack hold, approve the import of exactly
 * that, and read what came over, kind by kind, with what was skipped and why.
 * The page waits for the jobs app by being opened again.
 */
export default async function MigrationPage({
  params,
}: PageProps<'/studio/[slug]/setup/migration'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  if (!roleCan(membership.role, 'migration:run')) notFound();
  const [status, studio] = await Promise.all([
    getKernel().run(commands.migration.status, {}, actor),
    getKernel().run(commands.studio.get, {}, actor),
  ]);
  if (status.status !== 'done' || studio.status !== 'done') notFound();
  const t = await getTranslations();
  const { run } = status.output;
  const working = run?.status === 'surveying' || run?.status === 'importing';
  const report = (run?.report ?? {}) as Record<string, KindReport | undefined>;
  const number = (value: number | undefined) => (value === undefined ? '—' : String(value));
  // Skips and failures are codes the jobs app wrote, known only when the page is drawn: a
  // code the screen has no words for yet is shown as the code, never as a missing message.
  // A repository test checks the words under these names exist in both languages.
  const words = t as unknown as { (key: string): string; has: (key: string) => boolean };
  const said = (parent: 'skips' | 'failures', code: string): string => {
    const key = parent === 'skips' ? `migration.skips.${code}` : `migration.failures.${code}`;
    return words.has(key) ? words(key) : code;
  };

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('migration.title')}</h1>
        <p className="text-muted-foreground">{t('migration.intro')}</p>
      </div>
      <LookAgain active={working} />
      {run === null || run.status === 'failed' || run.status === 'done' ? (
        <SurveyButton slug={slug} again={run !== null} />
      ) : null}
      {run !== null && (
        <p role="status" className="text-sm">
          {t(`migration.status.${run.status}`)}
          {run.failure !== null && ` ${said('failures', run.failure)}`}
        </p>
      )}
      {run?.survey != null && (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[32rem] text-sm">
            <caption className="sr-only">{t('migration.table')}</caption>
            <thead className="bg-muted/50 text-left">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('migration.columns.kind')}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {t('migration.columns.source')}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {t('migration.columns.imported')}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {t('migration.columns.skipped')}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('migration.columns.why')}
                </th>
              </tr>
            </thead>
            <tbody>
              {IMPORT_KINDS.map((kind) => {
                const line = report[kind];
                return (
                  <tr key={kind} className="border-t" data-kind={kind}>
                    <th scope="row" className="px-3 py-2 text-left font-normal">
                      {t(`migration.kinds.${kind}`)}
                    </th>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {number(run.survey?.[kind])}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{number(line?.imported)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{number(line?.skipped)}</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {Object.entries(line?.skips ?? {})
                        .map(([code, count]) => `${said('skips', code)} (${String(count)})`)
                        .join(', ')}
                      {line !== undefined && !line.complete && (
                        <span className="font-medium text-destructive">
                          {' '}
                          {t('migration.incomplete')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {run?.status === 'surveyed' && <ImportButton slug={slug} runId={run.id} />}
      {run?.status === 'done' && (
        // The pages wait as drafts: look at them through a preview link, check them, then publish.
        <section aria-labelledby="migration-next" className="grid gap-3">
          <h2 id="migration-next" className="text-lg font-semibold">
            {t('migration.nextHeading')}
          </h2>
          <p className="text-sm">
            {t('migration.next')}{' '}
            <Link
              className="underline underline-offset-4"
              href={`/studio/${slug}/setup/website` as Route}
            >
              {t('migration.toWebsite')}
            </Link>
          </p>
          <DraftActions
            slug={slug}
            timeZone={studio.output.timeZone}
            mayEdit={roleCan(membership.role, 'site:edit')}
            mayPublish={roleCan(membership.role, 'site:publish')}
          />
        </section>
      )}
    </div>
  );
}
