'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useActionState, useEffect } from 'react';
import { fieldText } from '@/features/shell/form-text.ts';
import { idle } from '@/features/shell/form-state.ts';
import { updateNameAction } from './actions.ts';

export function NameForm({ name }: { name: string }) {
  const t = useTranslations();
  const [state, save, pending] = useActionState(updateNameAction, idle);
  const error = state.status === 'error' ? fieldText(t, state.fields?.name) : undefined;

  useEffect(() => {
    if (state.status === 'done') toast.done(t('auth.account.name.saved'));
  }, [state, t]);

  return (
    <form action={save} className="grid gap-4" noValidate>
      <Field id="name" label={t('auth.account.name.label')} error={error}>
        <Input
          id="name"
          name="name"
          defaultValue={name}
          autoComplete="name"
          required
          aria-invalid={error !== undefined}
          aria-describedby={fieldDescription('name', undefined, error)}
        />
      </Field>
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {t('shell.actions.save')}
        </Button>
      </div>
    </form>
  );
}
