import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { quantityForInput } from '@studio/core/invoicing';
import { minorToDecimal } from '@studio/core/money';
import type { Metadata, Route } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DocumentPreview } from '@/features/invoicing/document-preview.tsx';
import { DraftEditor } from '@/features/invoicing/draft-editor.tsx';
import { IssuedPanel } from '@/features/invoicing/issued-panel.tsx';
import { DocumentStatus } from '@/features/invoicing/status.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('invoicing.document.title') };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One invoice, quote or credit note: a draft to change and issue, or what was issued. */
export default async function DocumentPage({
  params,
}: PageProps<'/studio/[slug]/invoices/[documentId]'>) {
  const { slug, documentId } = await params;
  if (!UUID.test(documentId)) notFound();
  const { actor, membership } = await requireMember(slug);
  const [viewed, settings, clients, offer] = await Promise.all([
    getKernel().run(commands.document.view, { documentId }, actor),
    getKernel().run(commands.invoicing.settings, {}, actor),
    getKernel().run(commands.client.list, {}, actor),
    getKernel().run(commands.service.list, {}, actor),
  ]);
  if (
    viewed.status !== 'done' ||
    settings.status !== 'done' ||
    clients.status !== 'done' ||
    offer.status !== 'done'
  )
    notFound();
  const t = await getTranslations();
  const document = viewed.output;
  if (document.removed) notFound();
  const mayEdit = roleCan(membership.role, 'invoicing:edit');
  const { fields } = document;
  const kindName =
    document.kind === 'invoice'
      ? t('invoicing.document.kinds.invoice')
      : document.kind === 'quote'
        ? t('invoicing.document.kinds.quote')
        : t('invoicing.document.kinds.credit_note');

  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/invoices?kind=${document.kind}` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('invoicing.document.back')}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">
          {document.number === null
            ? t('invoicing.document.draftHeading', { kind: kindName })
            : `${kindName} ${document.number}`}
        </h1>
        <DocumentStatus status={document.status} payment={document.payment} />
      </div>
      {/* One above the other: the admin is never wide enough for an A4 page beside a form. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
        <div className="grid min-w-0 content-start gap-6">
          {document.status === 'draft' && mayEdit ? (
            <DraftEditor
              slug={slug}
              documentId={document.id}
              kind={document.kind}
              currency={fields.currency}
              updatedAt={document.updatedAt}
              clients={clients.output.clients.map((client) => ({
                id: client.id,
                name: client.name,
              }))}
              rates={settings.output.settings.rates}
              studioTaxMode={settings.output.settings.taxMode}
              problems={document.problems}
              services={offer.output.services.map((service) => ({
                id: service.id,
                name: service.name,
                // A price only where the service has one in the document's currency.
                unitPrice:
                  service.price !== null && service.price.currency === fields.currency
                    ? minorToDecimal(service.price.amountMinor, fields.currency)
                    : '',
              }))}
              initial={{
                clientId: document.clientId,
                locale: fields.locale,
                taxMode: fields.taxMode,
                pricesIncludeTax: fields.pricesIncludeTax,
                discount:
                  fields.discountMinor === 0
                    ? ''
                    : minorToDecimal(fields.discountMinor, fields.currency),
                showCompany: fields.showCompany,
                serviceFrom: fields.serviceFrom ?? '',
                serviceUntil: fields.serviceUntil ?? '',
                validUntil: fields.validUntil ?? '',
                note: fields.note ?? '',
                lines: document.lines.map((line) => ({
                  description: line.description,
                  quantity: quantityForInput(line.quantityMilli, fields.locale),
                  unitPrice: minorToDecimal(line.unitPriceMinor, fields.currency),
                  rateBp: line.rateBp,
                  discount:
                    line.discountMinor === 0
                      ? ''
                      : minorToDecimal(line.discountMinor, fields.currency),
                })),
              }}
            />
          ) : document.status === 'issued' && document.number !== null ? (
            <IssuedPanel
              slug={slug}
              documentId={document.id}
              kind={document.kind}
              number={document.number}
              currency={fields.currency}
              archived={document.archived}
              mayEdit={mayEdit}
              maySend={roleCan(membership.role, 'invoicing:send')}
              mayRefund={roleCan(membership.role, 'payments:refund')}
              balanceMinor={document.payment?.balanceMinor ?? null}
              payments={document.payments}
              refunds={document.refunds}
              creditNotes={document.creditNotes}
              corrects={document.corrects}
            />
          ) : (
            <p className="text-muted-foreground">{t('invoicing.document.readOnly')}</p>
          )}
        </div>
        {document.snapshot === null ? (
          <p className="text-sm text-muted-foreground">{t('invoicing.document.noPreview')}</p>
        ) : (
          <DocumentPreview
            snapshot={document.snapshot}
            label={
              document.status === 'issued'
                ? t('invoicing.document.asIssued')
                : t('invoicing.document.asItWouldRead')
            }
          />
        )}
      </div>
    </div>
  );
}
