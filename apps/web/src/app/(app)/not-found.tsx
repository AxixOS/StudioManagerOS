import { Button } from '@studio/ui/button';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('shell.notFound.title') };
}

/**
 * Shown for an address that does not exist and, with the same words and the
 * same status, for a studio the visitor is not a member of. So an address
 * reveals nothing about which studios exist.
 */
export default async function NotFound() {
  const t = await getTranslations();
  return (
    <main className="mx-auto grid max-w-md gap-4 px-5 py-24 text-center">
      <p className="text-sm font-medium tracking-widest text-muted-foreground">404</p>
      <h1 className="text-3xl font-semibold tracking-tight">{t('shell.notFound.heading')}</h1>
      <p className="text-muted-foreground">{t('shell.notFound.body')}</p>
      <div>
        <Button asChild>
          <Link href="/start">{t('shell.notFound.home')}</Link>
        </Button>
      </div>
    </main>
  );
}
