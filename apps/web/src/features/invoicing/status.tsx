import { Badge } from '@studio/ui/card';
import { useTranslations } from 'next-intl';

export interface PaymentStateView {
  balanceMinor: number;
  status: 'paid' | 'partially_paid' | 'unpaid' | 'credited';
  overdue: boolean;
}

/** Where a document stands: a draft, issued, and for an invoice whether it is paid and on time. */
export function DocumentStatus({
  status,
  payment,
}: {
  status: 'draft' | 'issued';
  payment: PaymentStateView | null;
}) {
  const t = useTranslations();
  if (status === 'draft') return <Badge>{t('invoicing.status.draft')}</Badge>;
  if (payment === null) return <Badge tone="success">{t('invoicing.status.issued')}</Badge>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge
        tone={payment.status === 'paid' || payment.status === 'credited' ? 'success' : 'neutral'}
      >
        {payment.status === 'paid'
          ? t('invoicing.status.paid')
          : payment.status === 'partially_paid'
            ? t('invoicing.status.partially_paid')
            : payment.status === 'credited'
              ? t('invoicing.status.credited')
              : t('invoicing.status.unpaid')}
      </Badge>
      {payment.overdue && <Badge tone="warning">{t('invoicing.status.overdue')}</Badge>}
    </span>
  );
}
