import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Importer } from '@/features/clients/importer.tsx';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('clients.import.title') };
}

/** Bringing a list of clients in from a file (ADR 0046). The owner's call alone. */
export default async function ImportPage({ params }: PageProps<'/studio/[slug]/clients/import'>) {
  const { slug } = await params;
  const { membership } = await requireMember(slug);
  if (!roleCan(membership.role, 'clients:import')) notFound();
  const t = await getTranslations();
  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/clients` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('clients.detail.back')}
      </Link>
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('clients.import.heading')}</h1>
        <p className="text-muted-foreground">{t('clients.import.intro')}</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <Importer slug={slug} />
        </CardContent>
      </Card>
    </div>
  );
}
