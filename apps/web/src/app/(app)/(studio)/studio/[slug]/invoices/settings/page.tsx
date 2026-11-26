import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { InvoiceSettingsForm } from '@/features/invoicing/settings-form.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('invoicing.settings.title') };
}

/** How the studio invoices (ADR 0050). The notes where no VAT is charged are a draft until checked. */
export default async function InvoiceSettingsPage({
  params,
}: PageProps<'/studio/[slug]/invoices/settings'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const read = await getKernel().run(commands.invoicing.settings, {}, actor);
  if (read.status !== 'done') notFound();
  const t = await getTranslations();
  const { settings, wording } = read.output;
  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/invoices` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('invoicing.document.back')}
      </Link>
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('invoicing.settings.heading')}</h1>
        <p className="text-muted-foreground">{t('invoicing.settings.intro')}</p>
      </div>
      {wording.status === 'draft' && (
        // The notes are law: nobody may take the platform's draft for advice (plan decision 10).
        <p
          role="note"
          className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
        >
          {t('invoicing.settings.draftWording', { edition: wording.edition })}
        </p>
      )}
      <Card>
        <CardContent className="pt-6">
          <InvoiceSettingsForm
            slug={slug}
            settings={settings}
            mayChange={roleCan(membership.role, 'invoicing:settings')}
          />
        </CardContent>
      </Card>
    </div>
  );
}
