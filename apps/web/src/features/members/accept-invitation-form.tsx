'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';

export function AcceptInvitationForm({
  action,
  askName,
}: {
  action: (previous: FormState, form: FormData) => Promise<FormState>;
  /** True for a new account, which has no name yet. */
  askName: boolean;
}) {
  const t = useTranslations();
  const [state, accept, pending] = useActionState(action, idle);
  const nameError = state.status === 'error' ? fieldText(t, state.fields?.yourName) : undefined;
  const failed = state.status === 'error' && nameError === undefined;

  return (
    <form action={accept} className="grid gap-4" noValidate>
      {askName && (
        <Field id="yourName" label={t('members.join.yourName')} error={nameError}>
          <Input
            id="yourName"
            name="yourName"
            autoComplete="name"
            required
            aria-invalid={nameError !== undefined}
            aria-describedby={fieldDescription('yourName', undefined, nameError)}
          />
        </Field>
      )}
      {failed && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, state.code)}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {t('members.join.accept')}
        </Button>
      </div>
    </form>
  );
}
