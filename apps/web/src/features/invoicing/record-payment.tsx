'use client';

import { minorToDecimal } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { recordPaymentAction } from './payment-actions.ts';

/** Records money received against an invoice: how much, how, and on which day. */
export function RecordPayment({
  slug,
  documentId,
  currency,
  balanceMinor,
}: {
  slug: string;
  documentId: string;
  currency: string;
  balanceMinor: number;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const amountError = fieldText(t, problems.amountMinor);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('invoicing.payment.open')}
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next && !pending) setOpen(false);
          }}
        >
          <DialogContent>
            <DialogHeader title={t('invoicing.payment.title')} />
            <form
              className="grid gap-4"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                startTransition(async () => {
                  const result = await recordPaymentAction(slug, documentId, currency, form);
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
                  toast.done(t('invoicing.payment.done'));
                  router.refresh();
                });
              }}
            >
              <Field
                id="payment-amount"
                label={t('invoicing.payment.amount', { currency })}
                error={amountError}
              >
                <Input
                  id="payment-amount"
                  name="amount"
                  inputMode="decimal"
                  defaultValue={minorToDecimal(balanceMinor, currency)}
                  aria-invalid={amountError !== undefined}
                  aria-describedby={fieldDescription('payment-amount', undefined, amountError)}
                />
              </Field>
              <Field id="payment-method" label={t('invoicing.payment.method')}>
                <Input
                  id="payment-method"
                  name="method"
                  maxLength={60}
                  defaultValue={t('invoicing.payment.transfer')}
                />
              </Field>
              <Field id="payment-day" label={t('invoicing.payment.receivedOn')}>
                <Input id="payment-day" name="receivedOn" type="date" defaultValue={today} />
              </Field>
              <Field id="payment-reference" label={t('invoicing.payment.reference')}>
                <Input id="payment-reference" name="reference" maxLength={140} autoComplete="off" />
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
                  {t('invoicing.payment.save')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
