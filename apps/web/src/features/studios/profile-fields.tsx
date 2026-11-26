'use client';

import { LOCALES } from '@studio/core/settings';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { useTranslations } from 'next-intl';
import { useState, useSyncExternalStore } from 'react';
import { fieldText } from '@/features/shell/form-text.ts';
import type { FormState } from '@/features/shell/form-state.ts';

/** The browser's time zone does not change while the page is open. */
const subscribeToNothing = (): (() => void) => () => undefined;

export interface ProfileValues {
  name: string;
  defaultLocale: string;
  timeZone: string;
  currency: string;
}

/**
 * The four settings every studio chooses for itself. There are no defaults on
 * the server; for a new studio the browser's own time zone is offered as a
 * suggestion the person can see and change.
 */
export function ProfileFields({
  values,
  state,
  timeZones,
  currencies,
  suggestTimeZone = false,
  disabled = false,
  onNameChange,
}: {
  values: ProfileValues;
  state: FormState;
  timeZones: readonly string[];
  currencies: readonly string[];
  suggestTimeZone?: boolean;
  disabled?: boolean;
  onNameChange?: (name: string) => void;
}) {
  const t = useTranslations();
  const error = (name: string): string | undefined =>
    state.status === 'error' ? fieldText(t, state.fields?.[name]) : undefined;

  // The browser knows its time zone and the server does not. Reading it this way
  // gives the server an empty answer and the browser the real one, without a mismatch.
  const detected = useSyncExternalStore(
    subscribeToNothing,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => '',
  );
  const suggestion = suggestTimeZone && timeZones.includes(detected) ? detected : '';
  // Undefined until the person chooses, so their choice always wins over the suggestion.
  const [chosen, setTimeZone] = useState<string>();
  const timeZone = chosen ?? (values.timeZone === '' ? suggestion : values.timeZone);

  return (
    <>
      <Field id="name" label={t('studios.create.name')} error={error('name')}>
        <Input
          id="name"
          name="name"
          defaultValue={values.name}
          required
          disabled={disabled}
          autoComplete="organization"
          aria-invalid={error('name') !== undefined}
          aria-describedby={fieldDescription('name', undefined, error('name'))}
          onChange={(event) => onNameChange?.(event.target.value)}
        />
      </Field>

      <Field id="defaultLocale" label={t('studios.create.locale')} error={error('defaultLocale')}>
        <Select
          id="defaultLocale"
          name="defaultLocale"
          defaultValue={values.defaultLocale}
          required
          disabled={disabled}
          aria-invalid={error('defaultLocale') !== undefined}
          aria-describedby={fieldDescription('defaultLocale', undefined, error('defaultLocale'))}
        >
          <option value="">{t('studios.create.choose')}</option>
          {LOCALES.map((locale) => (
            <option key={locale} value={locale}>
              {t(`shell.languages.${locale}`)}
            </option>
          ))}
        </Select>
      </Field>

      <Field id="timeZone" label={t('studios.create.timeZone')} error={error('timeZone')}>
        <Select
          id="timeZone"
          name="timeZone"
          value={timeZone}
          required
          disabled={disabled}
          aria-invalid={error('timeZone') !== undefined}
          aria-describedby={fieldDescription('timeZone', undefined, error('timeZone'))}
          onChange={(event) => {
            setTimeZone(event.target.value);
          }}
        >
          <option value="">{t('studios.create.choose')}</option>
          {timeZones.map((zone) => (
            <option key={zone} value={zone}>
              {zone.replaceAll('_', ' ')}
            </option>
          ))}
        </Select>
      </Field>

      <Field id="currency" label={t('studios.create.currency')} error={error('currency')}>
        <Select
          id="currency"
          name="currency"
          defaultValue={values.currency}
          required
          disabled={disabled}
          aria-invalid={error('currency') !== undefined}
          aria-describedby={fieldDescription('currency', undefined, error('currency'))}
        >
          <option value="">{t('studios.create.choose')}</option>
          {currencies.map((currency) => (
            <option key={currency} value={currency}>
              {currency}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}
