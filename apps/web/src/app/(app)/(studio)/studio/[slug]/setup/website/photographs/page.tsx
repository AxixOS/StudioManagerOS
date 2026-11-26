import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent, CardHeader, CardTitle } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Library } from '@/features/media/library.tsx';
import { Uploader } from '@/features/media/uploader.tsx';
import { mediaUrl } from '@/features/site/load.ts';
import { WebsiteTabs } from '@/features/site/website-tabs.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('media.title') };
}

/**
 * The studio's photographs for its website: upload them, say what each shows,
 * and put them into a gallery on a page. Uploading sends a file straight from
 * the browser to storage; this page only lists what became of it.
 */
export default async function PhotographsPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/setup/website/photographs'>) {
  const { slug } = await params;
  const { before } = await searchParams;
  const { actor, membership } = await requireMember(slug);
  // An address can hold anything. Only a well-formed id continues a list.
  const cursor = z.uuid().safeParse(before);
  const [list, galleries, studio] = await Promise.all([
    getKernel().run(commands.asset.list, cursor.success ? { before: cursor.data } : {}, actor),
    getKernel().run(commands.page.galleries, {}, actor),
    getKernel().run(commands.studio.get, {}, actor),
  ]);
  if (list.status !== 'done' || galleries.status !== 'done' || studio.status !== 'done') {
    notFound();
  }

  const t = await getTranslations();
  const mayEdit = roleCan(membership.role, 'media:edit');
  const here = `/studio/${slug}/setup/website/photographs`;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('media.heading')}</h1>
        <p className="text-muted-foreground">{t('media.intro', { studio: membership.name })}</p>
      </div>
      <WebsiteTabs slug={slug} current="photographs" />

      {mayEdit && (
        <Card aria-labelledby="upload-heading">
          <CardHeader>
            <CardTitle id="upload-heading">{t('media.upload.heading')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Uploader slug={slug} />
          </CardContent>
        </Card>
      )}

      <Card aria-labelledby="library-heading">
        <CardHeader>
          <CardTitle id="library-heading">{t('media.library.heading')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Library
            slug={slug}
            assets={list.output.assets}
            removed={list.output.removed}
            galleries={galleries.output.galleries}
            mediaUrl={mediaUrl()}
            timeZone={studio.output.timeZone}
            mayEdit={mayEdit}
            olderHref={
              list.output.next === null ? null : (`${here}?before=${list.output.next}` as Route)
            }
          />
        </CardContent>
      </Card>
    </div>
  );
}
