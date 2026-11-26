'use client';

import { slugify } from '@studio/core/slug';
import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { useTranslations } from 'next-intl';
import { startTransition, useActionState, useState, useSyncExternalStore } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle } from '@/features/shell/form-state.ts';
import { createStudioAction } from './actions.ts';
import { ProfileFields } from './profile-fields.tsx';

/** A field's content does not announce itself: it is read when the form is drawn. */
const subscribeToNothing = (): (() => void) => () => undefined;
/** What the name field holds right now, as the browser has it. */
const nameInTheField = (): string =>
  document.querySelector<HTMLInputElement>('input[name="name"]')?.value ?? '';

export function CreateStudioForm({
  askName,
  locale,
  timeZones,
  currencies,
}: {
  /** True for a new account, which has no name yet. */
  askName: boolean;
  /** The language the person is using, offered as the studio's language. */
  locale: string;
  timeZones: readonly string[];
  currencies: readonly string[];
}) {
  const t = useTranslations();
  const [state, create, pending] = useActionState(createStudioAction, idle);
  // The address follows the name until the person edits the address themselves.
  const [ownSlug, setOwnSlug] = useState<string>();
  const [name, setName] = useState<string>();
  // Somebody who types the name before this script has arrived is seen by no
  // handler: the browser keeps the text, and nothing derives an address from it.
  // So the field itself is asked. The server's answer is empty, the browser's
  // is whatever was typed, and the address catches up the moment the script runs.
  const typedEarly = useSyncExternalStore(subscribeToNothing, nameInTheField, () => '');
  const slug = ownSlug ?? slugify(name ?? typedEarly);

  const error = (name: string): string | undefined =>
    state.status === 'error' ? fieldText(t, state.fields?.[name]) : undefined;
  const failed = state.status === 'error' && Object.keys(state.fields ?? {}).length === 0;
  const slugHint = t('studios.create.slugHint', { slug: slug === '' ? '…' : slug });

  return (
    <form
      className="grid gap-4"
      noValidate
      // Submitted by hand: a form's own action clears every field, and an answer
      // that is an error (a currency not chosen yet) must leave what was typed.
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => {
          create(form);
        });
      }}
    >
      {askName && (
        <Field id="yourName" label={t('studios.create.yourName')} error={error('yourName')}>
          <Input
            id="yourName"
            name="yourName"
            autoComplete="name"
            required
            aria-invalid={error('yourName') !== undefined}
            aria-describedby={fieldDescription('yourName', undefined, error('yourName'))}
          />
        </Field>
      )}

      <ProfileFields
        values={{ name: '', defaultLocale: locale, timeZone: '', currency: '' }}
        state={state}
        timeZones={timeZones}
        currencies={currencies}
        suggestTimeZone
        onNameChange={setName}
      />

      <Field id="slug" label={t('studios.create.slug')} hint={slugHint} error={error('slug')}>
        <Input
          id="slug"
          name="slug"
          value={slug}
          required
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={error('slug') !== undefined}
          aria-describedby={fieldDescription('slug', slugHint, error('slug'))}
          onChange={(event) => {
            setOwnSlug(event.target.value.toLowerCase());
          }}
        />
      </Field>

      {failed && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, state.code)}
        </p>
      )}
      <Button type="submit" disabled={pending} aria-busy={pending}>
        {t('studios.create.submit')}
      </Button>
    </form>
  );
}
