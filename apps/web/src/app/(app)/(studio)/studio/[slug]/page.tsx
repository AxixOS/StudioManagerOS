import { roleCan } from '@studio/core/auth';
import { Button } from '@studio/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { MonthFigures } from '@/features/reports/month-figures.tsx';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('studios.dashboard.title') };
}

/** The studio at a glance: this month's figures, from the report's one definition of each (ADR 0060). */
export default async function DashboardPage({ params }: PageProps<'/studio/[slug]'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const t = await getTranslations();

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('studios.dashboard.heading', { studio: membership.name })}
        </h1>
        <p className="text-muted-foreground">{t('studios.dashboard.intro')}</p>
      </div>
      {roleCan(membership.role, 'reports:read') && <MonthFigures slug={slug} actor={actor} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('studios.dashboard.profile.title')}</CardTitle>
            <CardDescription>{t('studios.dashboard.profile.body')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" asChild>
              <Link href={`/studio/${slug}/setup/profile`}>
                {t('studios.dashboard.profile.action')}
              </Link>
            </Button>
          </CardContent>
        </Card>
        {roleCan(membership.role, 'members:read') && (
          <Card>
            <CardHeader>
              <CardTitle>{t('studios.dashboard.team.title')}</CardTitle>
              <CardDescription>{t('studios.dashboard.team.body')}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="outline" asChild>
                <Link href={`/studio/${slug}/setup/team`}>
                  {t('studios.dashboard.team.action')}
                </Link>
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
