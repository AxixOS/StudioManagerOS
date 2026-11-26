'use client';

import { MERGE_FIELDS } from '@studio/core/contracts';
import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { saveTemplateAction } from './actions.ts';

/**
 * A contract template (ADR 0058): its name, its language, and its text, where
 * a line starting with `# ` is a heading and a field is written in brackets.
 */
export function TemplateEditor({
  slug,
  template,
}: {
  slug: string;
  template: { id: string; name: string; locale: 'de' | 'en'; body: string } | null;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const nameError = fieldText(t, state.fields?.name);
  const bodyError = fieldText(t, state.fields?.body);
  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(async () => {
          const next = await saveTemplateAction(slug, template?.id ?? null, form);
          setState(next);
          if (next.status === 'done' && next.id !== undefined) {
            toast.done(t('contracts.template.saved'));
            router.push(`/studio/${slug}/contracts/templates/${next.id}`);
            router.refresh();
          }
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field id="template-name" label={t('contracts.template.name')} error={nameError}>
          <Input
            id="template-name"
            name="name"
            maxLength={160}
            defaultValue={template?.name ?? ''}
            aria-invalid={nameError !== undefined}
            aria-describedby={fieldDescription('template-name', undefined, nameError)}
          />
        </Field>
        <Field id="template-locale" label={t('contracts.template.locale')}>
          <Select id="template-locale" name="locale" defaultValue={template?.locale ?? 'en'}>
            <option value="en">{t('contracts.template.locales.en')}</option>
            <option value="de">{t('contracts.template.locales.de')}</option>
          </Select>
        </Field>
      </div>
      <Field
        id="template-body"
        label={t('contracts.template.body')}
        hint={t('contracts.template.bodyHint')}
        error={bodyError}
      >
        <Textarea
          id="template-body"
          name="body"
          rows={18}
          defaultValue={template?.body ?? ''}
          className="font-mono text-sm"
          aria-invalid={bodyError !== undefined}
          aria-describedby={fieldDescription(
            'template-body',
            t('contracts.template.bodyHint'),
            bodyError,
          )}
        />
      </Field>
      <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">{t('contracts.template.fields')}</summary>
        <ul className="mt-3 grid gap-1 sm:grid-cols-2">
          {MERGE_FIELDS.map((merge) => (
            <li key={merge.key}>
              <code>[{merge.token}]</code>{' '}
              <span className="text-muted-foreground">{t(`contracts.fields.${merge.key}`)}</span>
            </li>
          ))}
        </ul>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {t('contracts.template.save')}
        </Button>
        {state.status === 'error' && nameError === undefined && bodyError === undefined && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {errorText(t, state.code)}
          </p>
        )}
      </div>
    </form>
  );
}
