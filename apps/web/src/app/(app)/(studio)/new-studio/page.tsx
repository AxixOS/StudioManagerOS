import { listCurrencies, listTimeZones } from '@studio/core/settings';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { CreateStudioForm } from '@/features/studios/create-studio-form.tsx';
import { requireUser } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('studios.create.title') };
}

// A placeholder for the onboarding of Phase 5, which will build the studio from its existing website.
export default async function NewStudioPage() {
  const person = await requireUser('/new-studio');
  const t = await getTranslations();
  return (
    <main className="mx-auto grid max-w-md gap-6 px-5 py-16">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('studios.create.heading')}</h1>
        <p className="text-muted-foreground">{t('studios.create.intro')}</p>
      </div>
      <Card>
        <CardContent>
          <CreateStudioForm
            askName={person.name.trim() === ''}
            locale={await getLocale()}
            timeZones={listTimeZones()}
            currencies={listCurrencies()}
          />
        </CardContent>
      </Card>
    </main>
  );
}
