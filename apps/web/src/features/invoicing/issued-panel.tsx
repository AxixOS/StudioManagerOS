'use client';

import { formatMoney } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import type { Route } from 'next';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { createCreditNoteAction } from './actions.ts';
import { NewDocument } from './new-document.tsx';
import { reversePaymentAction } from './payment-actions.ts';
import { RecordPayment } from './record-payment.tsx';
import { RefundPayment } from '@/features/payments/refund-payment.tsx';
import { SendInvoice } from '@/features/payments/send-invoice.tsx';
import { RedeemVoucher } from '@/features/vouchers/redeem-voucher.tsx';

interface Payment {
  id: string;
  amountMinor: number;
  method: string;
  reference: string | null;
  receivedOn: string;
  reversed: boolean;
  source: 'manual' | 'stripe' | 'voucher';
  refundableMinor: number;
}

interface Refund {
  id: string;
  amountMinor: number;
  status: 'requested' | 'pending' | 'succeeded' | 'failed';
  creditNoteId: string | null;
}

/** What can still happen to an issued document: its PDF, a correction, payments. */
export function IssuedPanel({
  slug,
  documentId,
  kind,
  number,
  currency,
  archived,
  mayEdit,
  maySend,
  mayRefund,
  balanceMinor,
  payments,
  refunds,
  creditNotes,
  corrects,
}: {
  slug: string;
  documentId: string;
  kind: 'invoice' | 'quote' | 'credit_note';
  number: string;
  currency: string;
  archived: boolean;
  mayEdit: boolean;
  /** Emailing the invoice with its link, and giving money back: the owner's calls (ADR 0051). */
  maySend: boolean;
  mayRefund: boolean;
  balanceMinor: number | null;
  payments: readonly Payment[];
  refunds: readonly Refund[];
  creditNotes: readonly {
    id: string;
    number: string | null;
    status: 'draft' | 'issued';
    grossMinor: number;
  }[];
  corrects: { id: string; number: string | null } | null;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [reversing, setReversing] = useState<Payment>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const money = (minor: number) => formatMoney(minor, currency, locale, { cents: 'always' });
  const day = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
      new Date(`${value}T00:00:00Z`),
    );

  return (
    <section className="grid gap-4 rounded-lg border p-4" aria-labelledby="issued-heading">
      <h2 id="issued-heading" className="text-base font-medium">
        {t('invoicing.issued.heading', { number })}
      </h2>
      <p className="text-sm text-muted-foreground">{t('invoicing.issued.fixed')}</p>
      <div className="flex flex-wrap items-center gap-2">
        {archived ? (
          <a
            href={`/studio/${slug}/invoices/${documentId}/pdf`}
            className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium"
          >
            {t('invoicing.issued.pdf')}
          </a>
        ) : (
          <span className="text-sm text-muted-foreground">{t('invoicing.issued.pdfComing')}</span>
        )}
        {mayEdit && kind === 'invoice' && (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              startTransition(async () => {
                const result = await createCreditNoteAction(slug, documentId);
                if (result.status === 'error') setError(errorText(t, result.code));
              });
            }}
          >
            {t('invoicing.issued.creditNote')}
          </Button>
        )}
        {mayEdit && kind === 'quote' && (
          <NewDocument
            slug={slug}
            kind="invoice"
            variant="outline"
            label={t('invoicing.issued.invoiceQuote')}
            from={{ fromQuoteId: documentId }}
          />
        )}
        {maySend && kind === 'invoice' && balanceMinor !== null && balanceMinor > 0 && (
          <SendInvoice slug={slug} documentId={documentId} balance={money(balanceMinor)} />
        )}
        {mayEdit && kind === 'invoice' && balanceMinor !== null && balanceMinor > 0 && (
          <RedeemVoucher slug={slug} documentId={documentId} />
        )}
        {mayEdit && kind === 'invoice' && balanceMinor !== null && balanceMinor > 0 && (
          <RecordPayment
            slug={slug}
            documentId={documentId}
            currency={currency}
            balanceMinor={balanceMinor}
          />
        )}
      </div>
      {error !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      {corrects !== null && (
        <p className="text-sm">
          {t('invoicing.issued.corrects')}{' '}
          <Link
            href={`/studio/${slug}/invoices/${corrects.id}` as Route}
            className="underline underline-offset-4"
          >
            {corrects.number ?? ''}
          </Link>
        </p>
      )}
      {creditNotes.length > 0 && (
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">{t('invoicing.issued.creditNotes')}</h3>
          <ul className="grid gap-1 text-sm">
            {creditNotes.map((note) => (
              <li key={note.id}>
                <Link
                  href={`/studio/${slug}/invoices/${note.id}` as Route}
                  className="underline underline-offset-4"
                >
                  {note.number ?? t('invoicing.status.draft')}
                </Link>{' '}
                {money(note.grossMinor)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {payments.length > 0 && (
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">{t('invoicing.issued.payments')}</h3>
          <ul className="grid gap-2 text-sm">
            {payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className={payment.reversed ? 'line-through' : undefined}>
                  {day(payment.receivedOn)} · {money(payment.amountMinor)} · {payment.method}
                  {payment.reference === null ? '' : ` · ${payment.reference}`}
                </span>
                {mayRefund && !payment.reversed && payment.refundableMinor > 0 && (
                  <RefundPayment
                    slug={slug}
                    paymentId={payment.id}
                    currency={currency}
                    refundableMinor={payment.refundableMinor}
                  />
                )}
                {payment.reversed ? (
                  <span className="text-muted-foreground">{t('invoicing.issued.reversed')}</span>
                ) : (
                  mayEdit &&
                  payment.source !== 'stripe' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setReversing(payment);
                      }}
                    >
                      {t('invoicing.issued.reverse')}
                    </Button>
                  )
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {refunds.length > 0 && (
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">{t('payments.refund.list')}</h3>
          <ul className="grid gap-1 text-sm">
            {refunds.map((refund) => (
              <li key={refund.id}>
                {money(refund.amountMinor)} · {t(`payments.refund.status.${refund.status}`)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ConfirmDialog
        open={reversing !== undefined}
        title={t('invoicing.issued.reverseTitle')}
        description={t('invoicing.issued.reverseText')}
        facts={
          reversing === undefined
            ? []
            : [{ label: t('invoicing.issued.amount'), value: money(reversing.amountMinor) }]
        }
        confirmLabel={t('invoicing.issued.reverse')}
        cancelLabel={t('shell.actions.cancel')}
        pending={pending}
        error={error}
        onConfirm={() => {
          if (reversing === undefined) return;
          startTransition(async () => {
            const result = await reversePaymentAction(slug, reversing.id);
            if (result.status === 'error') {
              setError(errorText(t, result.code));
              return;
            }
            setReversing(undefined);
            toast.done(t('invoicing.issued.reversedDone'));
            router.refresh();
          });
        }}
        onCancel={() => {
          setReversing(undefined);
          setError(undefined);
        }}
      />
    </section>
  );
}
