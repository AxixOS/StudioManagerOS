'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';

/** The one question onboarding asks: where is your website now? */
export function AddressForm({
  action,
  lastAddress,
}: {
  action: (previous: FormState, form: FormData) => Promise<FormState>;
  /** The address of the attempt before this one, so a second try does not start from nothing. */
  lastAddress: string;
}) {
  const t = useTranslations();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const hint = t('onboarding.address.hint');
  const fieldError = fieldText(t, state.fields?.url);
  const failed = state.status === 'error' && fieldError === undefined;

  return (
    <form
      className="grid max-w-xl gap-4"
      noValidate
      // Sent by hand, so an address that is refused stays in the field to be corrected.
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(async () => {
          setState(await action(idle, form));
        });
      }}
    >
      <Field id="url" label={t('onboarding.address.label')} hint={hint} error={fieldError}>
        <Input
          id="url"
          name="url"
          type="text"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={lastAddress}
          aria-describedby={fieldDescription('url', hint, fieldError)}
          aria-invalid={fieldError !== undefined}
          required
        />
      </Field>
      {failed && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, state.code)}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {t('onboarding.address.submit')}
        </Button>
      </div>
    </form>
  );
}
