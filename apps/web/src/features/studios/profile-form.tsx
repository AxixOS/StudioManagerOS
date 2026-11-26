'use client';

import { Button } from '@studio/ui/button';
import { Field, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useActionState, useEffect } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { ProfileFields, type ProfileValues } from './profile-fields.tsx';

export function ProfileForm({
  action,
  slug,
  values,
  timeZones,
  currencies,
  canEdit,
}: {
  action: (previous: FormState, form: FormData) => Promise<FormState>;
  slug: string;
  values: ProfileValues;
  timeZones: readonly string[];
  currencies: readonly string[];
  canEdit: boolean;
}) {
  const t = useTranslations();
  const [state, save, pending] = useActionState(action, idle);
  const failed = state.status === 'error' && Object.keys(state.fields ?? {}).length === 0;

  useEffect(() => {
    if (state.status === 'done') toast.done(t('studios.profile.saved'));
  }, [state, t]);

  return (
    <form action={save} className="grid gap-4" noValidate>
      <ProfileFields
        values={values}
        state={state}
        timeZones={timeZones}
        currencies={currencies}
        disabled={!canEdit}
      />
      <Field
        id="address"
        label={t('studios.profile.address')}
        hint={t('studios.profile.addressHint')}
      >
        <Input id="address" value={`/studio/${slug}`} readOnly aria-describedby="address-hint" />
      </Field>

      {failed && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, state.code)}
        </p>
      )}
      {canEdit ? (
        <div>
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {t('shell.actions.save')}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('studios.profile.readOnly')}</p>
      )}
    </form>
  );
}
