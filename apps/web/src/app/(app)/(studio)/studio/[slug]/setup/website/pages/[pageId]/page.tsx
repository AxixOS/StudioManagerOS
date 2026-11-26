import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { isCommandError } from '@studio/core/kernel';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { usablePictures } from '@/features/site/editor/load.ts';
import { PageEditor } from '@/features/site/editor/page-editor.tsx';
import { mediaUrl } from '@/features/site/load.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('site.editor.title') };
}

/**
 * The editor of one page. It opens the page's working copy, or its newest
 * version when nothing was changed since, and hands everything else to the
 * screen: the pages a link can lead to, the photographs a page can show, and
 * the studio's currency for a price.
 */
export default async function EditPage({
  params,
}: PageProps<'/studio/[slug]/setup/website/pages/[pageId]'>) {
  const { slug, pageId } = await params;
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();

  const opened = await kernel
    .run(commands.page.draft, { pageId }, actor)
    .catch((error: unknown) => {
      // No such page, an address that is no id, or a person who may not edit: all "not found".
      if (isCommandError(error)) return undefined;
      throw error;
    });
  if (opened?.status !== 'done') notFound();

  const [list, studio, pictures, drafts] = await Promise.all([
    kernel.run(commands.page.list, {}, actor),
    kernel.run(commands.studio.get, {}, actor),
    usablePictures(actor),
    kernel.run(commands.writing.drafts, { pageId }, actor),
  ]);
  if (list.status !== 'done' || studio.status !== 'done' || drafts.status !== 'done') {
    notFound();
  }

  const page = opened.output;
  const line = list.output.pages.find((other) => other.id === page.pageId);
  return (
    <PageEditor
      slug={slug}
      page={page}
      mayPublish={roleCan(membership.role, 'site:publish')}
      // A link leads to a page in the same language, other than the page itself.
      links={list.output.pages
        .filter((other) => other.locale === page.locale && other.id !== page.pageId)
        .map((other) => ({ path: other.path, title: other.title }))}
      pictures={pictures}
      mediaUrl={mediaUrl()}
      currency={studio.output.currency}
      pageKind={line?.kind ?? 'page'}
      writingDrafts={drafts.output.drafts}
      // A translation is made from a page in the other language.
      translationSources={list.output.pages
        .filter((other) => other.locale !== page.locale)
        .map((other) => ({ id: other.id, title: other.title, path: other.path }))}
    />
  );
}
