'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { checkStripeAction, disableReceiptsAction, proposeReceiptsAction } from './actions.ts';

export interface PaymentsStatus {
  account: {
    connected: boolean;
    cardPayments: 'inactive' | 'pending' | 'active';
    requirementsDue: number;
    preparing: boolean;
    failure: string | null;
    checkedAt: string | null;
  } | null;
  receiptsOn: boolean;
}

/**
 * The studio's own Stripe account (ADR 0051): connect it, finish onboarding
 * at Stripe, and see whether it takes cards; and receipts, a standing approval.
 * Coming back from Stripe the page reloads itself for a little while (the
 * page's refresh), as the jobs app asks Stripe what changed.
 */
export function PaymentsPanel({
  slug,
  status,
  mayConnect,
}: {
  slug: string;
  status: PaymentsStatus;
  mayConnect: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const flow = useProposal(slug);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const { account } = status;
  const active = account?.cardPayments === 'active';

  return (
    <div className="grid gap-8">
      <section className="grid gap-3" aria-labelledby="stripe-heading">
        <h2 id="stripe-heading" className="text-lg font-medium">
          {t('payments.account.heading')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('payments.account.intro')}</p>
        <p role="status" className="text-sm font-medium">
          {account === null || !account.connected
            ? t('payments.account.notConnected')
            : active
              ? t('payments.account.active')
              : account.cardPayments === 'pending'
                ? t('payments.account.pending')
                : t('payments.account.unfinished', { due: account.requirementsDue })}
        </p>
        {account?.failure != null && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t('payments.account.failed')}
          </p>
        )}
        {mayConnect && (
          <div className="flex flex-wrap gap-2">
            {!active && (
              // A plain link: the route asks the jobs app for a link to Stripe, then follows it.
              <a
                href={`/studio/${slug}/invoices/payments/connect`}
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
              >
                {account?.connected === true
                  ? t('payments.account.continue')
                  : t('payments.account.connect')}
              </a>
            )}
            {account?.connected === true && (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  startTransition(async () => {
                    const result = await checkStripeAction(slug);
                    if (result.status === 'error') setError(errorText(t, result.code));
                    else toast.done(t('payments.account.checking'));
                  });
                }}
              >
                {t('payments.account.check')}
              </Button>
            )}
          </div>
        )}
        {error !== undefined && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="receipts-heading">
        <h2 id="receipts-heading" className="text-lg font-medium">
          {t('payments.receipts.heading')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('payments.receipts.intro')}</p>
        <p className="text-sm">
          {status.receiptsOn ? t('payments.receipts.on') : t('payments.receipts.off')}
        </p>
        {mayConnect && (
          <div>
            {status.receiptsOn ? (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  startTransition(async () => {
                    const result = await disableReceiptsAction(slug);
                    if (result.status === 'error') {
                      setError(errorText(t, result.code));
                      return;
                    }
                    toast.done(t('payments.receipts.stopped'));
                    router.refresh();
                  });
                }}
              >
                {t('payments.receipts.stop')}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={flow.pending}
                onClick={() => {
                  flow.propose(() => proposeReceiptsAction(slug));
                }}
              >
                {t('payments.receipts.start')}
              </Button>
            )}
          </div>
        )}
      </section>
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('payments.receipts.confirmTitle')}
        description={t('payments.receipts.confirmText')}
        facts={[]}
        confirmLabel={t('payments.receipts.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('payments.receipts.started'));
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </div>
  );
}
