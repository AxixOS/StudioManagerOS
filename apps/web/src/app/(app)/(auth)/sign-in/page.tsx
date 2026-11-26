import { authorizeAgain, MAGIC_LINK_MINUTES, safePathSchema } from '@studio/auth';
import { getEnv } from '@studio/config/env';
import { product } from '@studio/config/product';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SignInForm } from '@/features/auth/sign-in-form.tsx';
import { currentPerson } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('auth.signIn.title') };
}

export default async function SignInPage({ searchParams }: PageProps<'/sign-in'>) {
  const query = await searchParams;
  // A sign-in an MCP client started (ADR 0057) carries its authorization on afterwards.
  const asked = safePathSchema.safeParse(authorizeAgain(query) ?? query.redirectTo);
  const redirectTo = asked.success ? asked.data : undefined;
  // Checked above to be a path inside this app, so it is safe to go there.
  if ((await currentPerson()) !== null) redirect((redirectTo ?? '/start') as Route);

  const t = await getTranslations();
  return (
    <main className="mx-auto grid max-w-md gap-6 px-5 py-16 sm:py-24">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('auth.signIn.heading', { product: product.name })}
        </h1>
        <p className="text-muted-foreground">{t('auth.signIn.intro')}</p>
      </div>

      {query.error !== undefined && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm font-medium text-destructive"
        >
          {t('auth.signIn.linkError')}
        </p>
      )}

      <Card>
        <CardContent>
          <SignInForm redirectTo={redirectTo} linkMinutes={MAGIC_LINK_MINUTES} />
        </CardContent>
      </Card>

      {getEnv().APP_ENV === 'preview' && (
        <p className="rounded-md border bg-muted p-3 text-sm">
          {t('auth.signIn.preview.notice')}{' '}
          <Link href="/sandbox" className="font-medium underline underline-offset-4">
            {t('auth.signIn.preview.link')}
          </Link>
        </p>
      )}
    </main>
  );
}
