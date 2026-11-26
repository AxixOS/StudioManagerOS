import { Button } from '@studio/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import Link from 'next/link';
import { NameForm } from '@/features/auth/name-form.tsx';
import { Passkeys } from '@/features/auth/passkeys.tsx';
import { getAuth } from '@/server/auth.ts';
import { requireUser } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('auth.account.title') };
}

/** A person's own account: their name and their passkeys. It belongs to no studio. */
export default async function AccountPage() {
  const person = await requireUser('/account');
  const passkeys = await getAuth().api.listPasskeys({ headers: await headers() });
  const t = await getTranslations();
  const format = await getFormatter();

  return (
    <main className="mx-auto grid max-w-xl gap-6 px-5 py-16">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('auth.account.heading')}</h1>
        <p className="text-muted-foreground">
          {t('auth.account.signedInAs', { email: person.email })}
        </p>
      </div>

      <Card>
        <CardContent>
          <NameForm name={person.name} />
        </CardContent>
      </Card>

      <Card aria-labelledby="passkeys-heading">
        <CardHeader>
          <CardTitle id="passkeys-heading">{t('auth.account.passkeys.heading')}</CardTitle>
          <CardDescription>{t('auth.account.passkeys.intro')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Passkeys
            passkeys={passkeys.map((passkey) => ({
              id: passkey.id,
              addedOn: format.dateTime(new Date(passkey.createdAt), { dateStyle: 'medium' }),
            }))}
          />
        </CardContent>
      </Card>

      <div>
        <Button variant="link" className="h-auto p-0" asChild>
          <Link href="/start">{t('auth.account.back')}</Link>
        </Button>
      </div>
    </main>
  );
}
