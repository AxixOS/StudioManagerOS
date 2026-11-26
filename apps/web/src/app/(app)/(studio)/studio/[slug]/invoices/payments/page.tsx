import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PaymentsPanel } from '@/features/payments/payments-panel.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('payments.page.title') };
}

/** Taking payments by card (ADR 0051): the studio's own Stripe account, and receipts. */
export default async function PaymentsPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/invoices/payments'>) {
  const { slug } = await params;
  const query = await searchParams;
  const { actor, membership } = await requireMember(slug);
  const read = await getKernel().run(commands.payments.status, {}, actor);
  if (read.status !== 'done') notFound();
  const t = await getTranslations();
  // Back from Stripe: the jobs app is reading the account. The page reloads itself a few
  // times to show what it finds, then stops; there is no timer in the web app (ADR 0007).
  const back = Number(query.back);
  const waiting =
    Number.isInteger(back) &&
    back > 0 &&
    back < 15 &&
    read.output.account?.cardPayments !== 'active';
  return (
    <div className="grid gap-6">
      {waiting && (
        <meta
          httpEquiv="refresh"
          content={`2;url=/studio/${slug}/invoices/payments?back=${String(back + 1)}`}
        />
      )}
      <Link
        href={`/studio/${slug}/invoices` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('invoicing.document.back')}
      </Link>
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('payments.page.heading')}</h1>
        <p className="text-muted-foreground">{t('payments.page.intro')}</p>
      </div>
      {query.failed !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {t('payments.account.failed')}
        </p>
      )}
      <Card>
        <CardContent className="pt-6">
          <PaymentsPanel
            slug={slug}
            status={read.output}
            mayConnect={roleCan(membership.role, 'payments:connect')}
          />
        </CardContent>
      </Card>
    </div>
  );
}
