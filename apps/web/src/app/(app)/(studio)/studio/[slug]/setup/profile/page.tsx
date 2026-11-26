import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { listCurrencies, listTimeZones } from '@studio/core/settings';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { updateStudioProfileAction } from '@/features/studios/actions.ts';
import { ProfileForm } from '@/features/studios/profile-form.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('studios.profile.title') };
}

export default async function StudioProfilePage({
  params,
}: PageProps<'/studio/[slug]/setup/profile'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const result = await getKernel().run(commands.studio.get, {}, actor);
  if (result.status !== 'done') notFound();
  const studio = result.output;
  const t = await getTranslations();

  return (
    <div className="grid max-w-xl gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('studios.profile.heading')}</h1>
        <p className="text-muted-foreground">{t('studios.profile.intro')}</p>
      </div>
      <Card>
        <CardContent>
          <ProfileForm
            action={updateStudioProfileAction.bind(null, slug)}
            slug={studio.slug}
            values={{
              name: studio.name,
              defaultLocale: studio.defaultLocale,
              timeZone: studio.timeZone,
              currency: studio.currency,
            }}
            timeZones={listTimeZones()}
            currencies={listCurrencies()}
            canEdit={roleCan(membership.role, 'studio:update')}
          />
        </CardContent>
      </Card>
    </div>
  );
}
