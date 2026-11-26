'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeSendAction } from './actions.ts';

/**
 * Emails an issued invoice to its client with a link to read it and pay it
 * (ADR 0051): a proposal, so the person sees to whom and for how much before
 * it goes. A new send makes a new link, and the one before stops working.
 */
export function SendInvoice({
  slug,
  documentId,
  balance,
}: {
  slug: string;
  documentId: string;
  /** What is still open, formatted: the email says it. */
  balance: string;
}) {
  const t = useTranslations();
  const flow = useProposal(slug);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={flow.pending}
        onClick={() => {
          flow.propose(() => proposeSendAction(slug, documentId));
        }}
      >
        {t('payments.send.open')}
      </Button>
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="w-full text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('payments.send.title')}
        description={t('payments.send.text')}
        facts={[
          { label: t('payments.send.to'), value: flow.proposal?.facts.to ?? '' },
          { label: t('payments.send.balance'), value: balance },
        ]}
        confirmLabel={t('payments.send.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('payments.send.done'));
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </>
  );
}
