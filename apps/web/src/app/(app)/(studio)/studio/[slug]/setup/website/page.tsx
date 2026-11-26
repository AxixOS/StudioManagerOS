import { getEnv } from '@studio/config/env';
import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { siteOrigin } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@studio/ui/card';
import { ExternalLink, Pencil } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AssistantsSwitch } from '@/features/site/assistants-switch.tsx';
import { LookChooser } from '@/features/site/look-chooser.tsx';
import { MovePage } from '@/features/site/move-page.tsx';
import { NewPage } from '@/features/site/new-page.tsx';
import { PageActions } from '@/features/site/page-actions.tsx';
import { SchedulePage } from '@/features/site/schedule-page.tsx';
import { onStudioClock } from '@/features/site/studio-clock.ts';
import { WebsiteTabs } from '@/features/site/website-tabs.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('site.title') };
}

const cell = 'px-4 py-3 text-left align-middle';

/**
 * The studio's public site, from the inside: which pages exist, which version
 * of each is live, and how the site looks. Editing a page's content arrives
 * with the editor; publishing and the look are here.
 */
export default async function WebsitePage({ params }: PageProps<'/studio/[slug]/setup/website'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const [site, list, studio, assistants] = await Promise.all([
    getKernel().run(commands.site.get, {}, actor),
    getKernel().run(commands.page.list, {}, actor),
    getKernel().run(commands.studio.get, {}, actor),
    getKernel().run(commands.site.assistants, {}, actor),
  ]);
  if (
    site.status !== 'done' ||
    list.status !== 'done' ||
    studio.status !== 'done' ||
    assistants.status !== 'done'
  ) {
    notFound();
  }

  const t = await getTranslations();
  const locale = await getLocale();
  const { timeZone } = studio.output;
  const { host, look } = site.output;
  const { pages } = list.output;
  const origin = host === null ? null : siteOrigin(getEnv().APP_URL, host);
  const mayPublish = roleCan(membership.role, 'site:publish');
  const mayEdit = roleCan(membership.role, 'site:edit');
  // The language a new page starts in: the one the studio writes in.
  const home = studio.output.defaultLocale === 'en' ? 'en' : 'de';
  const addressOf = (path: string): string =>
    `${origin ?? ''}${path === '/' && origin !== null ? '/' : path}`;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">{t('site.heading')}</h1>
          <p className="text-muted-foreground">{t('site.intro', { studio: membership.name })}</p>
        </div>
        {origin === null ? (
          <p className="text-sm text-muted-foreground">{t('site.noHost')}</p>
        ) : (
          <Button variant="outline" asChild>
            <a href={`${origin}/`} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden />
              {t('site.view')}
            </a>
          </Button>
        )}
      </div>

      <WebsiteTabs slug={slug} current="pages" />

      <Card aria-labelledby="pages-heading">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
          <div className="grid gap-1.5">
            <CardTitle id="pages-heading">{t('site.pages.heading')}</CardTitle>
            <CardDescription>{t('site.pages.intro')}</CardDescription>
          </div>
          {mayEdit && <NewPage slug={slug} home={home} />}
        </CardHeader>
        <CardContent className="overflow-x-auto px-2">
          {pages.length === 0 ? (
            <p className="px-4 text-sm text-muted-foreground">{t('site.pages.none')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th scope="col" className={cell}>
                    {t('site.pages.page')}
                  </th>
                  <th scope="col" className={cell}>
                    {t('site.pages.address')}
                  </th>
                  <th scope="col" className={cell}>
                    {t('site.pages.language')}
                  </th>
                  <th scope="col" className={cell}>
                    {t('site.pages.status')}
                  </th>
                  <th scope="col" className={cell} />
                </tr>
              </thead>
              <tbody>
                {pages.map((page) => (
                  <tr key={page.id} className="border-t">
                    <th scope="row" className={`${cell} font-medium`}>
                      <span className="flex flex-wrap items-center gap-2">
                        {page.title}
                        {page.kind !== 'page' && (
                          <Badge>{t(`site.pages.kinds.${page.kind}`)}</Badge>
                        )}
                      </span>
                    </th>
                    <td className={cell}>
                      {page.publishedVersion === null || origin === null ? (
                        <span className="text-muted-foreground">{page.path}</span>
                      ) : (
                        <a
                          href={addressOf(page.path)}
                          target="_blank"
                          rel="noreferrer"
                          className="underline underline-offset-4"
                        >
                          {page.path}
                        </a>
                      )}
                    </td>
                    <td className={cell}>{t(`shell.languages.${page.locale}`)}</td>
                    <td className={cell}>
                      <span className="flex flex-wrap gap-2">
                        {page.publishedVersion === null ? (
                          <Badge>{t('site.pages.draft')}</Badge>
                        ) : (
                          <Badge tone="success">{t('site.pages.live')}</Badge>
                        )}
                        {page.publishedVersion !== null &&
                          page.latestVersion !== page.publishedVersion && (
                            <Badge>
                              {t('site.pages.waiting', { version: page.latestVersion })}
                            </Badge>
                          )}
                        {/* Somebody's typing waits in the editor, newer than every version. */}
                        {page.draft && <Badge>{t('site.pages.changes')}</Badge>}
                        {page.scheduled !== null && (
                          <Badge>
                            {t('site.pages.scheduled', {
                              when: onStudioClock(page.scheduled.at, locale, timeZone),
                            })}
                          </Badge>
                        )}
                      </span>
                    </td>
                    <td className={`${cell} text-right`}>
                      <span className="flex flex-wrap items-center justify-end gap-2">
                        {mayEdit && (
                          <Button size="sm" variant="outline" asChild>
                            <Link
                              href={`/studio/${slug}/setup/website/pages/${page.id}`}
                              aria-label={t('site.pages.editLabel', { page: page.title })}
                            >
                              <Pencil aria-hidden />
                              {t('site.pages.edit')}
                            </Link>
                          </Button>
                        )}
                        {mayPublish && <MovePage slug={slug} page={page} />}
                        {mayPublish && <SchedulePage slug={slug} page={page} timeZone={timeZone} />}
                        {mayPublish && <PageActions slug={slug} page={page} />}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card aria-labelledby="look-heading">
        <CardHeader>
          <CardTitle id="look-heading">{t('site.look.heading')}</CardTitle>
          <CardDescription>{t('site.look.intro')}</CardDescription>
        </CardHeader>
        <CardContent>
          <LookChooser slug={slug} current={look} mayPublish={mayPublish} />
        </CardContent>
      </Card>

      <Card aria-labelledby="assistants-heading">
        <CardHeader>
          <CardTitle id="assistants-heading">{t('site.assistants.heading')}</CardTitle>
          <CardDescription>{t('site.assistants.intro')}</CardDescription>
        </CardHeader>
        <CardContent>
          <AssistantsSwitch
            slug={slug}
            answers={assistants.output.answers}
            address={origin === null ? null : `${origin}/mcp`}
            mayPublish={mayPublish}
          />
        </CardContent>
      </Card>
    </div>
  );
}
