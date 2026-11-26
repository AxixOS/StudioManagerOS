'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { countersignAction } from './actions.ts';

/**
 * The studio's signature on a contract its client signed (ADR 0058): the
 * person who signs for the studio types their name and ticks the same box the
 * client ticked, in the contract's language. Then the contract is executed.
 */
export function Countersign({
  slug,
  contractId,
  consent,
  name,
}: {
  slug: string;
  contractId: string;
  /** The words of the box, as they are kept with the signature. */
  consent: string;
  /** The signing person's name as the app knows it, to start from. */
  name: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const nameError = fieldText(t, state.fields?.name);
  const signatureError = fieldText(t, state.fields?.signature ?? state.fields?.['signature.name']);
  const consentError =
    state.fields?.consent === undefined ? undefined : t('contracts.countersign.needsConsent');
  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(async () => {
          const next = await countersignAction(slug, contractId, form);
          setState(next);
          if (next.status === 'done') {
            toast.done(t('contracts.countersign.done'));
            router.refresh();
          }
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="countersign-name" label={t('contracts.countersign.name')} error={nameError}>
          <Input
            id="countersign-name"
            name="name"
            maxLength={120}
            defaultValue={name}
            autoComplete="name"
            aria-invalid={nameError !== undefined}
            aria-describedby={fieldDescription('countersign-name', undefined, nameError)}
          />
        </Field>
        <Field
          id="countersign-signature"
          label={t('contracts.countersign.signature')}
          hint={t('contracts.countersign.signatureHint')}
          error={signatureError}
        >
          <Input
            id="countersign-signature"
            name="signature"
            maxLength={120}
            autoComplete="off"
            aria-invalid={signatureError !== undefined}
            aria-describedby={fieldDescription(
              'countersign-signature',
              t('contracts.countersign.signatureHint'),
              signatureError,
            )}
          />
        </Field>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="consent"
          value="yes"
          className="mt-0.5 size-4"
          aria-invalid={consentError !== undefined}
        />
        <span>{consent}</span>
      </label>
      {consentError !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {consentError}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {t('contracts.countersign.submit')}
        </Button>
        {state.status === 'error' &&
          nameError === undefined &&
          signatureError === undefined &&
          consentError === undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {errorText(t, state.code)}
            </p>
          )}
      </div>
    </form>
  );
}
