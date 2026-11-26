'use client';

import type { ClientDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input, Select, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type ComponentProps } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { saveClientAction } from './actions.ts';

export interface Option {
  id: string;
  name: string;
}

interface Props {
  slug: string;
  /** The client to change, or `null` to add one. */
  client: ClientDto | null;
  companies: readonly Option[];
  sources: readonly Option[];
  onClose: () => void;
}

/** A field of the form as text; anything else counts as empty. */
const textOf = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

const LINES = ['email', 'phone', 'street', 'postcode', 'city', 'country'] as const;
const LINE_LABEL = {
  email: 'clients.fields.email',
  phone: 'clients.fields.phone',
  street: 'clients.fields.street',
  postcode: 'clients.fields.postcode',
  city: 'clients.fields.city',
  country: 'clients.fields.country',
} as const;
const LINE_INPUT: Record<(typeof LINES)[number], ComponentProps<'input'>> = {
  email: { type: 'email', autoComplete: 'off', maxLength: 254 },
  phone: { type: 'tel', autoComplete: 'off', maxLength: 40 },
  street: { autoComplete: 'off', maxLength: 200 },
  postcode: { autoComplete: 'off', maxLength: 20 },
  city: { autoComplete: 'off', maxLength: 100 },
  country: { autoComplete: 'off', maxLength: 100 },
};

/**
 * The form for one client. Sent by hand, so what was typed stays in the
 * fields when the server gives it back. Every field but a name is optional.
 */
export function ClientDialog({ slug, client, companies, sources, onClose }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const optional = (label: string): string => t('clients.fields.optional', { label });
  const problem = (name: string): string | undefined => fieldText(t, problems[name]);

  const line = (name: (typeof LINES)[number]) => {
    const id = `client-${name}`;
    const error = problem(name);
    return (
      <Field key={name} id={id} label={optional(t(LINE_LABEL[name]))} error={error}>
        <Input
          id={id}
          name={name}
          defaultValue={client?.[name] ?? ''}
          aria-invalid={error !== undefined}
          aria-describedby={fieldDescription(id, undefined, error)}
          {...LINE_INPUT[name]}
        />
      </Field>
    );
  };
  const nameHint = t('clients.form.nameHint');
  const notesHint = t('clients.fields.notesHint');
  const lastNameError = problem('lastName');

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader
          title={
            client === null
              ? t('clients.form.addTitle')
              : t('clients.form.editTitle', { name: client.name })
          }
        />
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            startTransition(async () => {
              const result = await saveClientAction(slug, client?.id ?? null, form);
              if (result.status === 'error') {
                setProblems(result.fields ?? {});
                setFormError(
                  Object.keys(result.fields ?? {}).length === 0
                    ? errorText(t, result.code)
                    : undefined,
                );
                return;
              }
              const name = `${textOf(form, 'firstName')} ${textOf(form, 'lastName')}`.trim();
              toast.done(t('clients.form.saved', { name }));
              onClose();
              if (client === null)
                router.push(`/studio/${slug}/clients/${result.clientId}` as Route);
              else router.refresh();
            });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="client-firstName" label={t('clients.fields.firstName')}>
              <Input
                id="client-firstName"
                name="firstName"
                defaultValue={client?.firstName ?? ''}
                maxLength={100}
                autoComplete="off"
              />
            </Field>
            <Field
              id="client-lastName"
              label={t('clients.fields.lastName')}
              hint={nameHint}
              error={lastNameError}
            >
              <Input
                id="client-lastName"
                name="lastName"
                defaultValue={client?.lastName ?? ''}
                maxLength={100}
                autoComplete="off"
                aria-invalid={lastNameError !== undefined}
                aria-describedby={fieldDescription('client-lastName', nameHint, lastNameError)}
              />
            </Field>
            {LINES.map(line)}
            <Field id="client-company" label={t('clients.fields.company')}>
              <Select id="client-company" name="companyId" defaultValue={client?.company?.id ?? ''}>
                <option value="">{t('clients.fields.noCompany')}</option>
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="client-source" label={t('clients.fields.source')}>
              <Select
                id="client-source"
                name="leadSourceId"
                defaultValue={client?.source?.id ?? ''}
              >
                <option value="">{t('clients.fields.noSource')}</option>
                {/* A source taken off the list stays on the client that came from it. */}
                {client?.source != null &&
                  !sources.some((source) => source.id === client.source?.id) && (
                    <option value={client.source.id}>{client.source.name}</option>
                  )}
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.name}
                  </option>
                ))}
              </Select>
            </Field>
            {client !== null && (
              <Field id="client-status" label={t('clients.fields.status')}>
                <Select id="client-status" name="status" defaultValue={client.status}>
                  <option value="active">{t('clients.fields.active')}</option>
                  <option value="inactive">{t('clients.fields.inactive')}</option>
                </Select>
              </Field>
            )}
          </div>
          <Field
            id="client-notes"
            label={optional(t('clients.fields.notes'))}
            hint={notesHint}
            error={problem('notes')}
          >
            <Textarea
              id="client-notes"
              name="notes"
              rows={4}
              defaultValue={client?.notes ?? ''}
              maxLength={5000}
              aria-describedby={fieldDescription('client-notes', notesHint, problem('notes'))}
            />
          </Field>
          {formError !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {formError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              {t('shell.actions.cancel')}
            </Button>
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {t('shell.actions.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
