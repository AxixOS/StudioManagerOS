'use client';

import type { AssetDto, GalleryDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AddToGallery } from './add-to-gallery.tsx';
import { PhotoCard } from './photo-card.tsx';
import { RemovedList } from './removed-list.tsx';

interface Props {
  slug: string;
  assets: readonly AssetDto[];
  removed: readonly AssetDto[];
  galleries: readonly GalleryDto[];
  mediaUrl: string;
  /** The studio's time zone, for the day until which a removed photograph can be put back. */
  timeZone: string;
  mayEdit: boolean;
  /** Where the next, older photographs are listed, if there are more. */
  olderHref: Route | null;
}

/** How often the library looks again while a photograph's sizes are being made. */
const LOOK_AGAIN_MILLISECONDS = 2000;

/**
 * The studio's photographs: what arrived and what became of it, the words for
 * each, and the way from here into a gallery on a page.
 */
export function Library({
  slug,
  assets,
  removed,
  galleries,
  mediaUrl,
  timeZone,
  mayEdit,
  olderHref,
}: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [added, setAdded] = useState<{ count: number; page: string; inEditor: boolean }>();

  // The image job works in the background. While it does, ask the server again every
  // two seconds; each answer is a new list, which arms the next look or ends the looking.
  const working = assets.some((asset) => asset.status === 'processing');
  useEffect(() => {
    if (!working) return;
    const timer = setTimeout(() => {
      router.refresh();
    }, LOOK_AGAIN_MILLISECONDS);
    return () => {
      clearTimeout(timer);
    };
  }, [working, assets, router]);

  // Only photographs that are still listed and ready can be on their way to a page.
  const chosen = assets.filter((asset) => selected.has(asset.id) && asset.status === 'ready');
  const allDescribed = chosen.every((asset) => asset.alt !== null);

  return (
    <div className="grid gap-6">
      {added !== undefined && (
        <p role="status" className="rounded-md border border-success/30 bg-success/10 p-4 text-sm">
          {added.inEditor
            ? t('media.add.doneInEditor', { count: added.count, page: added.page })
            : t('media.add.done', { count: added.count, page: added.page })}{' '}
          <Link
            href={`/studio/${slug}/setup/website`}
            className="font-medium underline underline-offset-4"
          >
            {t('media.add.publish')}
          </Link>
        </p>
      )}

      {assets.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('media.library.none')}</p>
      ) : (
        <>
          {mayEdit && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="grid gap-1 text-sm">
                <span aria-live="polite" className="font-medium">
                  {t('media.library.selected', { count: chosen.length })}
                </span>
                {chosen.length > 0 && !allDescribed && (
                  <span className="text-muted-foreground">{t('media.add.needsDescription')}</span>
                )}
              </p>
              <AddToGallery
                slug={slug}
                galleries={galleries}
                assetIds={chosen.map((asset) => asset.id)}
                ready={allDescribed}
                onAdded={(result) => {
                  setAdded(result);
                  setSelected(new Set());
                }}
              />
            </div>
          )}
          {mayEdit && (
            <p className="text-sm text-muted-foreground">{t('media.library.descriptionHint')}</p>
          )}
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {assets.map((asset) => (
              <PhotoCard
                // A new description from the server resets the field to it.
                key={`${asset.id}:${asset.alt ?? ''}`}
                slug={slug}
                asset={asset}
                mediaUrl={mediaUrl}
                mayEdit={mayEdit}
                selected={selected.has(asset.id)}
                onSelect={(on) => {
                  setSelected((current) => {
                    const next = new Set(current);
                    if (on) next.add(asset.id);
                    else next.delete(asset.id);
                    return next;
                  });
                }}
              />
            ))}
          </ul>
          {olderHref !== null && (
            <Button variant="outline" asChild className="justify-self-start">
              <Link href={olderHref}>{t('media.library.more')}</Link>
            </Button>
          )}
        </>
      )}

      {mayEdit && removed.length > 0 && (
        <RemovedList slug={slug} removed={removed} timeZone={timeZone} />
      )}
    </div>
  );
}
