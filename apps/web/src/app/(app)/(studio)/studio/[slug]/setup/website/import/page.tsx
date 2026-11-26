import { getEnv } from '@studio/config/env';
import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { READER } from '@studio/core/onboarding';
import { siteOrigin } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@studio/ui/card';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { startReadingAction } from '@/features/onboarding/actions.ts';
import { AddressForm } from '@/features/onboarding/address-form.tsx';
import { DraftActions } from '@/features/onboarding/draft-actions.tsx';
import { LookAgain } from '@/features/onboarding/look-again.tsx';
import { ProgressFeed } from '@/features/onboarding/progress-feed.tsx';
import { WebsiteTabs } from '@/features/site/website-tabs.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('onboarding.title') };
}

const ENDED = ['ready', 'refused', 'failed'];
const notice = 'grid gap-1 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm';

/**
 * A studio's way in: it gives the address of the website it has, and gets a
 * draft of its new one. This page starts the reading, shows what the reader
 * found as it finds it, and leads from the draft to its preview and to
 * publishing. Everything it shows was counted or read, never estimated.
 */
export default async function ImportPage({
  params,
}: PageProps<'/studio/[slug]/setup/website/import'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const [status, list, site, studio] = await Promise.all([
    getKernel().run(commands.onboarding.status, {}, actor),
    getKernel().run(commands.page.list, {}, actor),
    getKernel().run(commands.site.get, {}, actor),
    getKernel().run(commands.studio.get, {}, actor),
  ]);
  if (
    status.status !== 'done' ||
    list.status !== 'done' ||
    site.status !== 'done' ||
    studio.status !== 'done'
  ) {
    notFound();
  }

  const t = await getTranslations();
  const { run, attempts } = status.output;
  const { timeZone } = studio.output;
  const working = run !== null && !ENDED.includes(run.status);
  const summary = run?.status === 'ready' ? run.summary : null;
  // What the public does not see yet: every page whose newest version is not the live one.
  const waiting = list.output.pages.filter(
    (page) => page.latestVersion !== page.publishedVersion,
  ).length;
  const origin = site.output.host === null ? null : siteOrigin(getEnv().APP_URL, site.output.host);
  const mayRun = roleCan(membership.role, 'onboarding:run');

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('onboarding.heading')}</h1>
        <p className="text-muted-foreground">
          {t('onboarding.intro', { studio: membership.name })}
        </p>
      </div>
      <WebsiteTabs slug={slug} current="import" />
      <LookAgain active={working} />

      {run !== null && summary !== null && (
        <Card aria-labelledby="draft-heading">
          <CardHeader>
            <CardTitle id="draft-heading">{t('onboarding.result.heading')}</CardTitle>
            <CardDescription className="break-all">
              {waiting > 0
                ? t('onboarding.result.intro', { address: run.sourceUrl })
                : t('onboarding.result.introLive', { address: run.sourceUrl })}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{t('onboarding.result.pagesRead')}</dt>
              <dd>{summary.pagesRead}</dd>
              <dt className="text-muted-foreground">{t('onboarding.result.services')}</dt>
              <dd>{summary.services}</dd>
              <dt className="text-muted-foreground">{t('onboarding.result.prices')}</dt>
              <dd>{summary.prices}</dd>
              <dt className="text-muted-foreground">{t('onboarding.result.pictures')}</dt>
              <dd>{summary.pictures}</dd>
              <dt className="text-muted-foreground">{t('onboarding.result.leftOut')}</dt>
              <dd>{summary.leftOut}</dd>
              <dt className="text-muted-foreground">{t('onboarding.result.rating')}</dt>
              <dd>
                {summary.rating === null
                  ? t('onboarding.result.noRating')
                  : t('onboarding.result.ratingValue', summary.rating)}
              </dd>
              <dt className="text-muted-foreground">{t('onboarding.result.pages')}</dt>
              <dd>
                <ul>
                  {summary.draftPages.map((page) => (
                    <li key={page.path}>
                      {page.title} <span className="text-muted-foreground">{page.path}</span>
                    </li>
                  ))}
                </ul>
              </dd>
            </dl>
            <p className="text-sm text-muted-foreground">{t('onboarding.result.noPrices')}</p>
            {summary.pictures === 0 && (
              <p className="text-sm">
                {t('onboarding.result.noPictures')}{' '}
                <Link
                  href={`/studio/${slug}/setup/website/photographs`}
                  className="font-medium underline underline-offset-4"
                >
                  {t('onboarding.result.toPhotographs')}
                </Link>
              </p>
            )}

            {waiting > 0 ? (
              <DraftActions
                slug={slug}
                timeZone={timeZone}
                mayEdit={roleCan(membership.role, 'site:edit')}
                mayPublish={roleCan(membership.role, 'site:publish')}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <p role="status" className="text-sm font-medium">
                  {t('onboarding.result.live')}
                </p>
                {origin !== null && (
                  <Button variant="outline" asChild>
                    <a href={`${origin}/`} target="_blank" rel="noreferrer">
                      <ExternalLink aria-hidden />
                      {t('onboarding.result.view')}
                    </a>
                  </Button>
                )}
              </div>
            )}
            <p className="text-sm">
              <Link
                href={`/studio/${slug}/setup/services`}
                className="font-medium underline underline-offset-4"
              >
                {t('onboarding.result.toServices')}
              </Link>
            </p>
          </CardContent>
        </Card>
      )}

      {run?.status === 'refused' && run.refusal !== null && (
        <div role="alert" className={notice}>
          <h2 className="font-semibold">{t('onboarding.refusals.heading')}</h2>
          <p>{t(`onboarding.refusals.what.${run.refusal}`)}</p>
          <p>{t(`onboarding.refusals.next.${run.refusal}`)}</p>
        </div>
      )}
      {run?.status === 'failed' && (
        <div role="alert" className={notice}>
          <h2 className="font-semibold">{t('onboarding.failed.heading')}</h2>
          <p>{t('onboarding.failed.body')}</p>
        </div>
      )}

      {run !== null && (
        <Card aria-labelledby="progress-heading">
          <CardHeader>
            <CardTitle id="progress-heading">{t('onboarding.feed.heading')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ProgressFeed run={run} timeZone={timeZone} working={working} />
          </CardContent>
        </Card>
      )}

      {!working && (
        <Card aria-labelledby="address-heading">
          <CardHeader>
            <CardTitle id="address-heading">{t('onboarding.address.heading')}</CardTitle>
            <CardDescription>
              {t('onboarding.address.promise', { pages: READER.maxPages })}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {!mayRun ? (
              <p className="text-sm text-muted-foreground">{t('onboarding.address.ownerOrTeam')}</p>
            ) : attempts.used >= attempts.max ? (
              <p className="text-sm">{t('onboarding.address.usedUp', { max: attempts.max })}</p>
            ) : !attempts.budgetLeft ? (
              <p className="text-sm">{t('onboarding.address.noBudget')}</p>
            ) : (
              <>
                <AddressForm
                  action={startReadingAction.bind(null, slug)}
                  lastAddress={run?.sourceUrl ?? ''}
                />
                <p className="text-sm text-muted-foreground">
                  {t('onboarding.address.attempts', { used: attempts.used, max: attempts.max })}
                </p>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
