'use client';

import { MESSAGE_FIELDS } from '@studio/core/messages';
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
 * An email template (ADR 0059): a subject and paragraphs, a language, and
 * whether it is about something booked (always sent) or marketing (only to
 * existing clients who have not unsubscribed).
 */
export function TemplateEditor({
  slug,
  template,
}: {
  slug: string;
  template: {
    id: string;
    name: string;
    locale: 'de' | 'en';
    kind: 'service' | 'marketing';
    subject: string;
    body: string;
  } | null;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const error = (name: string) => fieldText(t, state.fields?.[name]);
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
            toast.done(t('messages.template.saved'));
            router.push(`/studio/${slug}/messages/templates/${next.id}`);
            router.refresh();
          }
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem_12rem]">
        <Field id="template-name" label={t('messages.template.name')} error={error('name')}>
          <Input
            id="template-name"
            name="name"
            maxLength={160}
            defaultValue={template?.name ?? ''}
          />
        </Field>
        <Field id="template-locale" label={t('messages.template.locale')}>
          <Select id="template-locale" name="locale" defaultValue={template?.locale ?? 'en'}>
            <option value="en">{t('messages.locales.en')}</option>
            <option value="de">{t('messages.locales.de')}</option>
          </Select>
        </Field>
        <Field id="template-kind" label={t('messages.template.kind')}>
          <Select id="template-kind" name="kind" defaultValue={template?.kind ?? 'service'}>
            <option value="service">{t('messages.kinds.service')}</option>
            <option value="marketing">{t('messages.kinds.marketing')}</option>
          </Select>
        </Field>
      </div>
      <Field id="template-subject" label={t('messages.template.subject')} error={error('subject')}>
        <Input
          id="template-subject"
          name="subject"
          maxLength={200}
          defaultValue={template?.subject ?? ''}
        />
      </Field>
      <Field
        id="template-body"
        label={t('messages.template.body')}
        hint={t('messages.template.bodyHint')}
        error={error('body')}
      >
        <Textarea
          id="template-body"
          name="body"
          rows={10}
          defaultValue={template?.body ?? ''}
          aria-describedby={fieldDescription(
            'template-body',
            t('messages.template.bodyHint'),
            error('body'),
          )}
        />
      </Field>
      <p className="text-sm text-muted-foreground">
        {t('messages.template.fields')}{' '}
        {MESSAGE_FIELDS.map((field) => `[${field.token}]`).join(' ')}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {t('messages.template.save')}
        </Button>
        {state.status === 'error' && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {errorText(t, state.code)}
          </p>
        )}
      </div>
    </form>
  );
}
