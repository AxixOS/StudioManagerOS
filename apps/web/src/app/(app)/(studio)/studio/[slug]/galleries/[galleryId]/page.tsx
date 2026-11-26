import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { gallerySizeKey, gallerySizesFor } from '@studio/core/galleries';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { GalleryPhotos } from '@/features/galleries/photos.tsx';
import { GallerySettings } from '@/features/galleries/settings.tsx';
import { GalleryViewers, SendGallery } from '@/features/galleries/viewers.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';
import { getStorage } from '@/server/storage.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('galleries.page.title') };
}

/** One gallery (ADR 0054): its photographs, its settings, who may look, and Send. */
export default async function GalleryPage({
  params,
}: PageProps<'/studio/[slug]/galleries/[galleryId]'>) {
  const { slug, galleryId } = await params;
  if (!UUID.test(galleryId)) notFound();
  const { actor, membership } = await requireMember(slug);
  const viewed = await getKernel().run(commands.gallery.view, { galleryId }, actor);
  if (viewed.status !== 'done' || viewed.output.removed) notFound();
  const gallery = viewed.output;
  const t = await getTranslations();
  const locale = await getLocale();
  const mayEdit = roleCan(membership.role, 'galleries:edit');
  const now = new Date();

  // How many viewers chose each photograph, by its public name.
  const chosen = new Map<string, number>();
  for (const viewer of gallery.viewers) {
    for (const photo of viewer.favourites) chosen.set(photo, (chosen.get(photo) ?? 0) + 1);
  }
  const nameOf = new Map(gallery.photos.map((photo) => [photo.publicId, photo.fileName]));
  const photos = await Promise.all(
    gallery.photos.map(async (photo) => {
      const small =
        photo.status === 'ready' && photo.width !== null && photo.pipelineVersion !== null
          ? gallerySizesFor(photo.width).find((size) => size.kind === 'show')
          : undefined;
      return {
        assetId: photo.assetId,
        fileName: photo.fileName,
        status: photo.status,
        src:
          small === undefined || photo.pipelineVersion === null
            ? null
            : await getStorage().presignShow({
                bucket: 'originals',
                key: gallerySizeKey(photo.publicId, photo.pipelineVersion, small),
                now,
              }),
        width: photo.width,
        height: photo.height,
        favourites: chosen.get(photo.publicId) ?? 0,
      };
    }),
  );
  const lastDay =
    gallery.lastDay === null
      ? null
      : new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
          new Date(`${gallery.lastDay}T00:00:00Z`),
        );

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link href={`/studio/${slug}/galleries`} className="underline">
            {t('galleries.page.back')}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{gallery.title}</h1>
        <p className="text-muted-foreground">
          {gallery.clientName}
          {' · '}
          {/* An open gallery says until when; a draft or a closed one says what it is. */}
          {gallery.state === 'open' && lastDay !== null
            ? t('galleries.page.until', { day: lastDay })
            : t(`galleries.state.${gallery.state}`)}
        </p>
        {roleCan(membership.role, 'galleries:send') && (
          <div className="flex flex-wrap items-center gap-3">
            <SendGallery slug={slug} galleryId={gallery.id} />
          </div>
        )}
      </div>
      <Card>
        <CardContent className="grid gap-4 pt-6">
          <h2 className="text-xl font-semibold">{t('galleries.photos.heading')}</h2>
          <GalleryPhotos slug={slug} galleryId={gallery.id} photos={photos} mayEdit={mayEdit} />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-4 pt-6">
          <h2 className="text-xl font-semibold">{t('galleries.viewers.heading')}</h2>
          <GalleryViewers
            slug={slug}
            galleryId={gallery.id}
            mayEdit={mayEdit}
            viewers={gallery.viewers.map((viewer) => ({
              ...viewer,
              favourites: viewer.favourites.map((photo) => nameOf.get(photo) ?? photo),
            }))}
          />
        </CardContent>
      </Card>
      {mayEdit && (
        <Card>
          <CardContent className="grid gap-4 pt-6">
            <h2 className="text-xl font-semibold">{t('galleries.settings.heading')}</h2>
            <GallerySettings
              slug={slug}
              galleryId={gallery.id}
              sent={gallery.sentAt !== null}
              values={{
                title: gallery.title,
                watermark: gallery.watermark,
                downloads: gallery.downloads,
                selecting: gallery.selecting,
                selectionMax: gallery.selectionMax,
                lastDay: gallery.lastDay,
              }}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
