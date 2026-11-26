'use client';

import { formatMoney, minorToDecimal } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { useProposal, type ProposalState } from '@/features/shell/proposal.ts';
import { proposeRefundAction } from './actions.ts';

/**
 * Gives money back for a card payment, through Stripe (ADR 0051). The amount
 * is typed first; then the person approves exactly that, and a credit note
 * for it follows when Stripe confirms.
 */
export function RefundPayment({
  slug,
  paymentId,
  currency,
  refundableMinor,
}: {
  slug: string;
  paymentId: string;
  currency: string;
  refundableMinor: number;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const flow = useProposal(slug);
  const [open, setOpen] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [amount, setAmount] = useState('');
  const [pending, startTransition] = useTransition();
  const amountError = fieldText(t, problems.amountMinor);

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('payments.refund.open')}
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next && !pending) setOpen(false);
          }}
        >
          <DialogContent>
            <DialogHeader title={t('payments.refund.title')} />
            <p className="text-sm text-muted-foreground">{t('payments.refund.text')}</p>
            <form
              className="grid gap-4"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const typed = form.get('amount');
                setAmount(typeof typed === 'string' ? typed : '');
                startTransition(async () => {
                  const result: ProposalState = await proposeRefundAction(
                    slug,
                    paymentId,
                    currency,
                    form,
                  );
                  if (result.status === 'error') {
                    setProblems(result.fields ?? {});
                    setFormError(
                      Object.keys(result.fields ?? {}).length === 0
                        ? errorText(t, result.code)
                        : undefined,
                    );
                    return;
                  }
                  setOpen(false);
                  flow.propose(() => Promise.resolve(result));
                });
              }}
            >
              <Field
                id="refund-amount"
                label={t('payments.refund.amount', { currency })}
                error={amountError}
              >
                <Input
                  id="refund-amount"
                  name="amount"
                  inputMode="decimal"
                  defaultValue={minorToDecimal(refundableMinor, currency)}
                  aria-invalid={amountError !== undefined}
                  aria-describedby={fieldDescription('refund-amount', undefined, amountError)}
                />
              </Field>
              {formError !== undefined && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {formError}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setOpen(false);
                  }}
                >
                  {t('shell.actions.cancel')}
                </Button>
                <Button type="submit" disabled={pending} aria-busy={pending}>
                  {t('payments.refund.next')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('payments.refund.confirmTitle')}
        description={t('payments.refund.confirmText')}
        facts={[
          {
            label: t('payments.refund.amountLabel'),
            value:
              flow.proposal === undefined
                ? amount
                : formatMoney(
                    Number(flow.proposal.facts.refund?.split(' ')[0] ?? 0),
                    currency,
                    locale,
                    {
                      cents: 'always',
                    },
                  ),
          },
        ]}
        confirmLabel={t('payments.refund.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('payments.refund.done'));
            router.refresh();
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </>
  );
}
