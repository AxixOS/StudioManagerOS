import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { formatMoney } from '@studio/core/money';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NewDocument } from '@/features/invoicing/new-document.tsx';
import { DocumentStatus } from '@/features/invoicing/status.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('invoicing.list.title') };
}

const KINDS = ['invoice', 'quote', 'credit_note'] as const;

const day = (value: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${value}T00:00:00Z`),
  );

/** The studio's invoices, quotes and credit notes (ADR 0008), newest first. */
export default async function InvoicesPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/invoices'>) {
  const { slug } = await params;
  const asked = (await searchParams).kind;
  const kind = KINDS.find((each) => each === asked) ?? 'invoice';
  const { actor, membership } = await requireMember(slug);
  const listed = await getKernel().run(commands.document.list, { kind, removed: false }, actor);
  if (listed.status !== 'done') notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const mayEdit = roleCan(membership.role, 'invoicing:edit');
  const documents = listed.output.documents;
  const tab = (each: (typeof KINDS)[number]) =>
    each === 'invoice'
      ? t('invoicing.list.kinds.invoice')
      : each === 'quote'
        ? t('invoicing.list.kinds.quote')
        : t('invoicing.list.kinds.credit_note');

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">{t('invoicing.list.heading')}</h1>
          <p className="text-muted-foreground">{t('invoicing.list.intro')}</p>
        </div>
        <div className="flex flex-wrap gap-4">
          <Link
            href={`/studio/${slug}/invoices/payments` as Route}
            className="text-sm text-muted-foreground underline underline-offset-4"
          >
            {t('payments.page.link')}
          </Link>
          <Link
            href={`/studio/${slug}/invoices/settings` as Route}
            className="text-sm text-muted-foreground underline underline-offset-4"
          >
            {t('invoicing.list.settings')}
          </Link>
        </div>
      </div>
      {mayEdit && (
        <div className="flex flex-wrap gap-2">
          <NewDocument slug={slug} kind="invoice" label={t('invoicing.list.newInvoice')} />
          <NewDocument
            slug={slug}
            kind="quote"
            variant="outline"
            label={t('invoicing.list.newQuote')}
          />
        </div>
      )}
      <nav aria-label={t('invoicing.list.kindsLabel')} className="flex flex-wrap gap-1 border-b">
        {KINDS.map((each) => (
          <Link
            key={each}
            href={`/studio/${slug}/invoices?kind=${each}` as Route}
            aria-current={each === kind ? 'page' : undefined}
            className={
              each === kind
                ? 'border-b-2 border-foreground px-3 py-2 text-sm font-medium'
                : 'px-3 py-2 text-sm text-muted-foreground'
            }
          >
            {tab(each)}
          </Link>
        ))}
      </nav>
      <Card>
        <CardContent className="p-0">
          {documents.length === 0 ? (
            <p className="p-6 text-muted-foreground">{t('invoicing.list.empty')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th scope="col" className="px-4 py-3 font-medium">
                      {t('invoicing.list.columns.number')}
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      {t('invoicing.list.columns.client')}
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      {t('invoicing.list.columns.date')}
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      {t('invoicing.list.columns.total')}
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      {t('invoicing.list.columns.status')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((document) => (
                    <tr key={document.id} className="border-b last:border-0">
                      <td className="px-4 py-3">
                        <Link
                          href={`/studio/${slug}/invoices/${document.id}` as Route}
                          className="font-medium underline-offset-4 hover:underline"
                        >
                          {document.number ?? t('invoicing.status.draft')}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        {document.clientName ?? t('invoicing.list.noClient')}
                      </td>
                      <td className="px-4 py-3">
                        {document.issueDate === null ? '' : day(document.issueDate, locale)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatMoney(document.grossMinor, document.currency, locale, {
                          cents: 'always',
                        })}
                      </td>
                      <td className="px-4 py-3">
                        <DocumentStatus status={document.status} payment={document.payment} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
