import { PageContent } from '@studio/site-blocks';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadDraftPreview } from '@/features/site/editor/load.ts';
import { mediaUrl } from '@/features/site/load.ts';

// Read on every request: the preview follows the working copy as it is saved.
export const dynamic = 'force-dynamic';

type Props = PageProps<'/draft/[slug]/[pageId]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, pageId } = await params;
  const preview = await loadDraftPreview(slug, pageId);
  const title = preview?.view.page?.title;
  return title === undefined ? {} : { title };
}

/**
 * A page's working copy, drawn by the same renderer as the live site. Only for
 * a signed-in member of the studio who may edit pages; anybody else is sent to
 * sign in or gets "not found".
 *
 * While something is missing in the working copy, this is the page's newest
 * version, and the layout says so: nothing half-finished is ever drawn.
 */
export default async function DraftPage({ params }: Props) {
  const { slug, pageId } = await params;
  const preview = await loadDraftPreview(slug, pageId);
  const page = preview?.view.page;
  if (page === undefined || page === null) notFound();
  return <PageContent page={page} mediaUrl={mediaUrl()} />;
}
