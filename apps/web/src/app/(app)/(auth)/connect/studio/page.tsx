import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { StudioPicker } from '@/features/connect/connect-forms.tsx';
import { membershipsOf, requireUser } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('connect.studio.title') };
}

/**
 * While an MCP client signs a person in (ADR 0057): the person works for more
 * than one studio, so they pick the one the client may act in.
 */
export default async function ConnectStudioPage() {
  const person = await requireUser('/start');
  const memberships = await membershipsOf(person.id);
  const t = await getTranslations();
  return (
    <main className="mx-auto grid max-w-md gap-6 px-5 py-16 sm:py-24">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('connect.studio.heading')}</h1>
        <p className="text-muted-foreground">{t('connect.studio.intro')}</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          {memberships.length === 0 ? (
            <p role="status" className="text-sm">
              {t('connect.studio.none')}
            </p>
          ) : (
            <StudioPicker
              studios={memberships.map((membership) => ({
                id: membership.studioId,
                name: membership.name,
              }))}
            />
          )}
        </CardContent>
      </Card>
    </main>
  );
}
