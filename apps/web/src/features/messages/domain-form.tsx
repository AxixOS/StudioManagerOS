'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { addDomainAction, checkDomainAction } from './actions.ts';

/**
 * The studio's own domain to send email from (ADR 0059): added once, then the
 * DNS records the email provider asks for, and "Check again" until it is
 * verified. Until then the studio's emails come from the platform's address.
 */
export function DomainForm({
  slug,
  domain,
}: {
  slug: string;
  domain: {
    domain: string;
    status: 'requested' | 'pending' | 'verified' | 'failed';
    records: { type: string; name: string; value: string; status: string }[];
  } | null;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  if (domain === null) {
    const domainError = fieldText(t, state.fields?.domain);
    return (
      <form
        className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          startTransition(async () => {
            const next = await addDomainAction(slug, form);
            setState(next);
            if (next.status === 'done') {
              toast.done(t('messages.domain.added'));
              router.refresh();
            }
          });
        }}
      >
        <Field
          id="sending-domain"
          label={t('messages.domain.label')}
          hint={t('messages.domain.hint')}
          error={domainError}
        >
          <Input
            id="sending-domain"
            name="domain"
            placeholder="studio.example"
            autoComplete="off"
            aria-invalid={domainError !== undefined}
            aria-describedby={fieldDescription(
              'sending-domain',
              t('messages.domain.hint'),
              domainError,
            )}
          />
        </Field>
        <Button type="submit" disabled={pending}>
          {t('messages.domain.add')}
        </Button>
        {state.status === 'error' && domainError === undefined && (
          <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
            {errorText(t, state.code)}
          </p>
        )}
      </form>
    );
  }
  return (
    <div className="grid gap-4">
      <p role="status" className="text-sm font-medium">
        {t(`messages.domain.states.${domain.status}`, { domain: domain.domain })}
      </p>
      {domain.records.length > 0 && (
        <div className="min-w-0 overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b">
                <th className="p-2 font-medium">{t('messages.domain.type')}</th>
                <th className="p-2 font-medium">{t('messages.domain.name')}</th>
                <th className="p-2 font-medium">{t('messages.domain.value')}</th>
              </tr>
            </thead>
            <tbody>
              {domain.records.map((record) => (
                <tr
                  key={`${record.type}-${record.name}-${record.value}`}
                  className="border-b last:border-0"
                >
                  <td className="p-2 align-top">{record.type}</td>
                  <td className="p-2 align-top break-all">{record.name}</td>
                  <td className="p-2 align-top break-all font-mono text-xs">{record.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {domain.status !== 'verified' && (
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          disabled={pending}
          onClick={() => {
            startTransition(async () => {
              const next = await checkDomainAction(slug);
              if (next.status === 'done') {
                toast.done(t('messages.domain.checking'));
                router.refresh();
              } else {
                toast.failed(errorText(t, next.code));
              }
            });
          }}
        >
          {t('messages.domain.check')}
        </Button>
      )}
    </div>
  );
}
