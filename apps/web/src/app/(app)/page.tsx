import { getEnv } from '@studio/config/env';
import { product } from '@studio/config/product';
import { Button } from '@studio/ui/button';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { checkHealth } from '@/features/health/check.ts';
import { StatusCard } from '@/features/health/status-card.tsx';

export const dynamic = 'force-dynamic';

// The front door of the app domain. Studios' public sites arrive in Phase 3, on their own hosts.
export default async function HomePage() {
  const env = getEnv();
  const t = await getTranslations();
  const report = env.APP_ENV === 'production' ? undefined : await checkHealth();
  return (
    <main className="mx-auto grid max-w-xl gap-8 px-5 py-16 sm:py-24">
      <div className="grid gap-4">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{product.name}</h1>
        <p className="text-lg text-muted-foreground">{t('studios.health.intro')}</p>
        <div>
          <Button asChild>
            <Link href="/sign-in">{t('studios.health.signIn')}</Link>
          </Button>
        </div>
      </div>
      {report !== undefined && <StatusCard env={env} report={report} />}
    </main>
  );
}
