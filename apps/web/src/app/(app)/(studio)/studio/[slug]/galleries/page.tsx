import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NewGallery } from '@/features/galleries/new-gallery.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('galleries.page.title') };
}

/** The studio's galleries, and a new one for a client (ADR 0054). */
export default async function GalleriesPage({ params }: PageProps<'/studio/[slug]/galleries'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();
  const mayEdit = roleCan(membership.role, 'galleries:edit');
  const [listed, clients] = await Promise.all([
    kernel.run(commands.gallery.list, { removed: false }, actor),
    mayEdit ? kernel.run(commands.client.list, {}, actor) : undefined,
  ]);
  if (listed.status !== 'done' || (clients !== undefined && clients.status !== 'done')) notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('galleries.page.heading')}</h1>
        <p className="text-muted-foreground">{t('galleries.page.intro')}</p>
      </div>
      {mayEdit && clients?.status === 'done' && (
        <NewGallery
          slug={slug}
          clients={clients.output.clients.map((client) => ({
            id: client.id,
            name: client.name,
            email: client.email,
          }))}
        />
      )}
      <Card>
        <CardContent className="pt-6">
          {listed.output.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('galleries.page.none')}</p>
          ) : (
            <ul className="grid gap-2">
              {listed.output.map((gallery) => (
                <li key={gallery.id} className="rounded-lg border p-3 text-sm">
                  <Link
                    href={`/studio/${slug}/galleries/${gallery.id}`}
                    className="font-medium underline"
                  >
                    {gallery.title}
                  </Link>
                  {' · '}
                  {gallery.clientName}
                  {' · '}
                  {t('galleries.page.photos', { count: gallery.photoCount })}
                  {' · '}
                  {t(`galleries.state.${gallery.state}`)}
                  {gallery.openUntil !== null &&
                    ` · ${t('galleries.page.until', { day: day(gallery.openUntil) })}`}
                  {gallery.submittedCount > 0 &&
                    ` · ${t('galleries.page.selections', { count: gallery.submittedCount })}`}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
