'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import {
  disableRemindersAction,
  proposeRemindersAction,
  saveInvoiceSettingsAction,
} from './payment-actions.ts';

interface Settings {
  country: string;
  taxMode: 'standard' | 'small_business';
  pricesIncludeTax: boolean;
  paymentTermsDays: number;
  accountHolder: string | null;
  iban: string | null;
  bic: string | null;
  remindersOn: boolean;
}

/** How the studio invoices, and whether clients are reminded of unpaid invoices. */
export function InvoiceSettingsForm({
  slug,
  settings,
  mayChange,
}: {
  slug: string;
  settings: Settings;
  mayChange: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const flow = useProposal(slug);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const problem = (name: string) => fieldText(t, problems[name]);

  return (
    <div className="grid gap-8">
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          startTransition(async () => {
            const result = await saveInvoiceSettingsAction(slug, form);
            if (result.status === 'error') {
              setProblems(result.fields ?? {});
              setFormError(
                Object.keys(result.fields ?? {}).length === 0
                  ? errorText(t, result.code)
                  : undefined,
              );
              return;
            }
            setProblems({});
            setFormError(undefined);
            toast.done(t('invoicing.settings.saved'));
            router.refresh();
          });
        }}
      >
        <fieldset disabled={!mayChange} className="grid gap-4 sm:grid-cols-2">
          <Field id="settings-country" label={t('invoicing.settings.country')}>
            <Select id="settings-country" name="country" defaultValue={settings.country}>
              <option value="AT">{t('invoicing.settings.countries.AT')}</option>
              <option value="DE">{t('invoicing.settings.countries.DE')}</option>
              <option value="GB">{t('invoicing.settings.countries.GB')}</option>
            </Select>
          </Field>
          <Field
            id="settings-tax"
            label={t('invoicing.settings.taxMode')}
            hint={t('invoicing.settings.taxModeHint')}
            error={problem('taxMode')}
          >
            <Select
              id="settings-tax"
              name="taxMode"
              defaultValue={settings.taxMode}
              aria-invalid={problem('taxMode') !== undefined}
              aria-describedby={fieldDescription(
                'settings-tax',
                t('invoicing.settings.taxModeHint'),
                problem('taxMode'),
              )}
            >
              <option value="standard">{t('invoicing.settings.standard')}</option>
              <option value="small_business">{t('invoicing.settings.smallBusiness')}</option>
            </Select>
          </Field>
          <Field
            id="settings-terms"
            label={t('invoicing.settings.terms')}
            error={problem('paymentTermsDays')}
          >
            <Input
              id="settings-terms"
              name="paymentTermsDays"
              inputMode="numeric"
              defaultValue={String(settings.paymentTermsDays)}
              aria-invalid={problem('paymentTermsDays') !== undefined}
              aria-describedby={fieldDescription(
                'settings-terms',
                undefined,
                problem('paymentTermsDays'),
              )}
            />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input
              type="checkbox"
              name="pricesIncludeTax"
              className="size-4"
              defaultChecked={settings.pricesIncludeTax}
            />
            {t('invoicing.settings.pricesIncludeTax')}
          </label>
          <Field
            id="settings-holder"
            label={t('invoicing.settings.accountHolder')}
            error={problem('accountHolder')}
          >
            <Input
              id="settings-holder"
              name="accountHolder"
              maxLength={140}
              defaultValue={settings.accountHolder ?? ''}
              aria-invalid={problem('accountHolder') !== undefined}
              aria-describedby={fieldDescription(
                'settings-holder',
                undefined,
                problem('accountHolder'),
              )}
            />
          </Field>
          <Field id="settings-iban" label={t('invoicing.settings.iban')} error={problem('iban')}>
            <Input
              id="settings-iban"
              name="iban"
              maxLength={42}
              autoComplete="off"
              spellCheck={false}
              defaultValue={settings.iban ?? ''}
              aria-invalid={problem('iban') !== undefined}
              aria-describedby={fieldDescription('settings-iban', undefined, problem('iban'))}
            />
          </Field>
          <Field id="settings-bic" label={t('invoicing.settings.bic')} error={problem('bic')}>
            <Input
              id="settings-bic"
              name="bic"
              maxLength={11}
              autoComplete="off"
              spellCheck={false}
              defaultValue={settings.bic ?? ''}
              aria-invalid={problem('bic') !== undefined}
              aria-describedby={fieldDescription('settings-bic', undefined, problem('bic'))}
            />
          </Field>
        </fieldset>
        {formError !== undefined && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {formError}
          </p>
        )}
        {mayChange && (
          <div>
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {t('invoicing.settings.save')}
            </Button>
          </div>
        )}
      </form>

      <section className="grid gap-3" aria-labelledby="reminders-heading">
        <h2 id="reminders-heading" className="text-lg font-medium">
          {t('invoicing.settings.reminders')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('invoicing.settings.remindersIntro')}</p>
        <p className="text-sm">
          {settings.remindersOn
            ? t('invoicing.settings.remindersOn')
            : t('invoicing.settings.remindersOff')}
        </p>
        {mayChange && (
          <div>
            {settings.remindersOn ? (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  startTransition(async () => {
                    const result = await disableRemindersAction(slug);
                    if (result.status === 'error') {
                      setFormError(errorText(t, result.code));
                      return;
                    }
                    toast.done(t('invoicing.settings.remindersStopped'));
                    router.refresh();
                  });
                }}
              >
                {t('invoicing.settings.remindersStop')}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={flow.pending}
                onClick={() => {
                  flow.propose(() => proposeRemindersAction(slug));
                }}
              >
                {t('invoicing.settings.remindersStart')}
              </Button>
            )}
          </div>
        )}
      </section>
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('invoicing.settings.remindersConfirmTitle')}
        description={t('invoicing.settings.remindersConfirmText')}
        facts={[]}
        confirmLabel={t('invoicing.settings.remindersApprove')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('invoicing.settings.remindersStarted'));
            router.refresh();
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </div>
  );
}
