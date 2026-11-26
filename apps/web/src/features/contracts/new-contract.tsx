'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Select } from '@studio/ui/form';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { createContractAction } from './actions.ts';

/** Starts a contract for one of the studio's clients from a template, then opens it. */
export function NewContract({
  slug,
  clients,
  templates,
}: {
  slug: string;
  clients: { id: string; name: string; email: string | null }[];
  templates: { id: string; name: string }[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const clientError = fieldText(t, state.fields?.clientId);
  const templateError = fieldText(t, state.fields?.templateId);

  if (clients.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('contracts.new.noClients')}</p>;
  }
  if (templates.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('contracts.new.noTemplates')}</p>;
  }
  return (
    <form
      className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(async () => {
          const next = await createContractAction(slug, form);
          setState(next);
          if (next.status === 'done' && next.id !== undefined) {
            router.push(`/studio/${slug}/contracts/${next.id}`);
          }
        });
      }}
    >
      <Field id="contract-client" label={t('contracts.new.client')} error={clientError}>
        <Select
          id="contract-client"
          name="clientId"
          defaultValue=""
          aria-invalid={clientError !== undefined}
          aria-describedby={fieldDescription('contract-client', undefined, clientError)}
        >
          <option value="" disabled>
            {t('contracts.new.choose')}
          </option>
          {clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.email === null ? client.name : `${client.name} (${client.email})`}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="contract-template" label={t('contracts.new.template')} error={templateError}>
        <Select
          id="contract-template"
          name="templateId"
          defaultValue=""
          aria-invalid={templateError !== undefined}
          aria-describedby={fieldDescription('contract-template', undefined, templateError)}
        >
          <option value="" disabled>
            {t('contracts.new.choose')}
          </option>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </Select>
      </Field>
      <Button type="submit" disabled={pending}>
        {t('contracts.new.create')}
      </Button>
      {state.status === 'error' && clientError === undefined && templateError === undefined && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-3">
          {errorText(t, state.code)}
        </p>
      )}
    </form>
  );
}
