import { Button } from '@studio/ui/button';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { membershipsOf, requireUser } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('auth.start.title') };
}

/**
 * Where a person lands after signing in: straight into their studio, to the
 * form that creates one if they have none, or to a choice if they have several.
 */
export default async function StartPage() {
  const person = await requireUser('/start');
  const memberships = await membershipsOf(person.id);
  if (memberships.length === 0) redirect('/new-studio');
  const [only] = memberships;
  if (memberships.length === 1 && only !== undefined) redirect(`/studio/${only.slug}`);

  const t = await getTranslations();
  return (
    <main className="mx-auto grid max-w-md gap-6 px-5 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{t('auth.start.heading')}</h1>
      <Card>
        <CardContent className="grid gap-2">
          {memberships.map((membership) => (
            <Button key={membership.studioId} variant="outline" className="justify-between" asChild>
              <Link href={`/studio/${membership.slug}`}>
                <span>{membership.name}</span>
                <span className="text-muted-foreground">{t(`shell.roles.${membership.role}`)}</span>
              </Link>
            </Button>
          ))}
        </CardContent>
      </Card>
      <div>
        <Button variant="link" className="h-auto p-0" asChild>
          <Link href="/new-studio">{t('auth.start.create')}</Link>
        </Button>
      </div>
    </main>
  );
}
