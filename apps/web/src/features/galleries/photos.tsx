'use client';

import { Button } from '@studio/ui/button';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { Uploader } from '@/features/media/uploader.tsx';
import { errorText } from '@/features/shell/form-text.ts';
import { beginGalleryUploadAction, removePhotoAction, restorePhotoAction } from './actions.ts';

export interface AdminPhoto {
  assetId: string;
  fileName: string;
  status: 'uploading' | 'processing' | 'ready' | 'failed';
  /** A small clean size, signed for the hour; `null` until the pipeline made it. */
  src: string | null;
  width: number | null;
  height: number | null;
  /** How many viewers marked it as a favourite. */
  favourites: number;
}

/**
 * A gallery's photographs in the admin: uploaded straight to storage through
 * the library's uploader, shown from their private sizes, taken out with Undo.
 */
export function GalleryPhotos({
  slug,
  galleryId,
  photos,
  mayEdit,
}: {
  slug: string;
  galleryId: string;
  photos: AdminPhoto[];
  mayEdit: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const remove = (photo: AdminPhoto): void => {
    startTransition(async () => {
      const removed = await removePhotoAction(slug, galleryId, photo.assetId);
      if (removed.status === 'error') {
        toast.failed(errorText(t, removed.code));
        return;
      }
      router.refresh();
      toast.undoable(t('galleries.photos.removed', { name: photo.fileName }), {
        label: t('shell.actions.undo'),
        run: () => {
          void restorePhotoAction(slug, galleryId, photo.assetId).then(() => {
            router.refresh();
          });
        },
      });
    });
  };

  return (
    <div className="grid gap-4">
      {mayEdit && <Uploader slug={slug} begin={beginGalleryUploadAction.bind(null, galleryId)} />}
      {photos.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('galleries.photos.none')}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((photo) => (
            <li
              key={photo.assetId}
              className="grid content-start gap-2 rounded-lg border p-2 text-sm"
            >
              {photo.src === null ? (
                <div className="grid aspect-[4/3] place-items-center rounded-md bg-muted text-muted-foreground">
                  {photo.status === 'failed'
                    ? t('galleries.photos.failed')
                    : t('galleries.photos.processing')}
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- a private picture at an address signed for the hour: the framework's optimiser would fetch it and keep a copy.
                <img
                  src={photo.src}
                  alt=""
                  width={photo.width ?? undefined}
                  height={photo.height ?? undefined}
                  loading="lazy"
                  decoding="async"
                  className="aspect-[4/3] w-full rounded-md bg-muted object-contain"
                />
              )}
              <span className="truncate font-medium">{photo.fileName}</span>
              {photo.favourites > 0 && (
                <span className="text-muted-foreground">
                  {t('galleries.photos.favourites', { count: photo.favourites })}
                </span>
              )}
              {mayEdit && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  aria-label={t('galleries.photos.removeNamed', { name: photo.fileName })}
                  onClick={() => {
                    remove(photo);
                  }}
                >
                  {t('galleries.photos.remove')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
