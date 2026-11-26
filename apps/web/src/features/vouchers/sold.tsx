'use client';

import { formatMoney } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeVoucherRefundAction } from './actions.ts';

export interface SoldRow {
  id: string;
  kind: 'session' | 'value';
  productName: string;
  codeHint: string;
  valueMinor: number;
  leftMinor: number;
  priceMinor: number;
  currency: string;
  buyerName: string;
  recipientName: string | null;
  validUntil: string | null;
  state: 'usable' | 'spent' | 'voided' | 'expired';
  issuedAt: string;
  refundable: boolean;
}

/**
 * The vouchers sold (ADR 0052), newest first: each by the last four characters
 * of its code, what is left of it, and who bought it. An unused one can be
 * given back within 14 days, approved as a charge.
 */
export function SoldVouchers({
  slug,
  vouchers,
  mayRefund,
}: {
  slug: string;
  vouchers: readonly SoldRow[];
  mayRefund: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const flow = useProposal(slug);
  const money = (minor: number, currency: string) =>
    formatMoney(minor, currency, locale, { cents: 'always' });
  const STATE = {
    usable: t('vouchers.sold.states.usable'),
    spent: t('vouchers.sold.states.spent'),
    voided: t('vouchers.sold.states.voided'),
    expired: t('vouchers.sold.states.expired'),
  } as const;

  return (
    <section className="grid gap-3" aria-labelledby="sold-heading">
      <h2 id="sold-heading" className="text-lg font-medium">
        {t('vouchers.sold.heading')}
      </h2>
      {vouchers.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('vouchers.sold.none')}</p>
      ) : (
        <ul className="grid gap-2">
          {vouchers.map((voucher) => (
            <li
              key={voucher.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
            >
              <div className="grid min-w-0 gap-1">
                <span className="font-medium">
                  {voucher.productName} · <span className="font-mono">…{voucher.codeHint}</span>
                </span>
                <span className="text-muted-foreground">
                  {t('vouchers.sold.left', {
                    left: money(voucher.leftMinor, voucher.currency),
                    value: money(voucher.valueMinor, voucher.currency),
                  })}
                  {' · '}
                  {STATE[voucher.state]}
                  {' · '}
                  {voucher.recipientName ?? voucher.buyerName}
                </span>
              </div>
              {mayRefund && voucher.refundable && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={flow.pending}
                  onClick={() => {
                    flow.propose(() => proposeVoucherRefundAction(slug, voucher.id));
                  }}
                >
                  {t('vouchers.sold.refund')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('vouchers.sold.refundTitle')}
        description={t('vouchers.sold.refundText')}
        facts={[
          { label: t('vouchers.sold.code'), value: `…${flow.proposal?.facts.voucher ?? ''}` },
        ]}
        confirmLabel={t('vouchers.sold.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('vouchers.sold.refunding'));
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </section>
  );
}
