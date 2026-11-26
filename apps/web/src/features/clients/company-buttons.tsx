'use client';

import type { CompanyDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { Plus } from 'lucide-react';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { saveCompanyAction, setCompanyRemovedAction } from './actions.ts';

/** A field of the form as text; anything else counts as empty. */
const textOf = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

const LINES = ['vatId', 'email', 'phone', 'street', 'postcode', 'city', 'country'] as const;
const LINE_LABEL = {
  vatId: 'clients.companies.vatId',
  email: 'clients.fields.email',
  phone: 'clients.fields.phone',
  street: 'clients.fields.street',
  postcode: 'clients.fields.postcode',
  city: 'clients.fields.city',
  country: 'clients.fields.country',
} as const;

/** The form for one company. */
function CompanyDialog({
  slug,
  company,
  onClose,
}: {
  slug: string;
  company: CompanyDto | null;
  onClose: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const problem = (name: string): string | undefined => fieldText(t, problems[name]);
  const optional = (label: string): string => t('clients.fields.optional', { label });
  const nameError = problem('name');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader
          title={
            company === null
              ? t('clients.companies.addTitle')
              : t('clients.companies.editTitle', { name: company.name })
          }
        />
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            startTransition(async () => {
              const result = await saveCompanyAction(slug, company?.id ?? null, form);
              if (result.status === 'error') {
                setProblems(result.fields ?? {});
                setFormError(
                  Object.keys(result.fields ?? {}).length === 0
                    ? errorText(t, result.code)
                    : undefined,
                );
                return;
              }
              toast.done(t('clients.companies.saved', { name: textOf(form, 'name').trim() }));
              onClose();
              if (company === null)
                router.push(`/studio/${slug}/clients/companies/${result.companyId}` as Route);
              else router.refresh();
            });
          }}
        >
          <Field id="company-name" label={t('clients.companies.name')} error={nameError}>
            <Input
              id="company-name"
              name="name"
              defaultValue={company?.name ?? ''}
              maxLength={200}
              required
              autoComplete="off"
              aria-invalid={nameError !== undefined}
              aria-describedby={fieldDescription('company-name', undefined, nameError)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {LINES.map((name) => {
              const id = `company-${name}`;
              const error = problem(name);
              return (
                <Field key={name} id={id} label={optional(t(LINE_LABEL[name]))} error={error}>
                  <Input
                    id={id}
                    name={name}
                    defaultValue={company?.[name] ?? ''}
                    autoComplete="off"
                    aria-invalid={error !== undefined}
                    aria-describedby={fieldDescription(id, undefined, error)}
                  />
                </Field>
              );
            })}
          </div>
          <Field
            id="company-notes"
            label={optional(t('clients.fields.notes'))}
            hint={t('clients.fields.notesHint')}
          >
            <Textarea
              id="company-notes"
              name="notes"
              rows={3}
              defaultValue={company?.notes ?? ''}
              maxLength={5000}
              aria-describedby={fieldDescription(
                'company-notes',
                t('clients.fields.notesHint'),
                undefined,
              )}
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

/** "Add a company", on the list of companies. */
export function AddCompany({ slug }: { slug: string }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        <Plus aria-hidden="true" />
        {t('clients.companies.add')}
      </Button>
      {open && (
        <CompanyDialog
          slug={slug}
          company={null}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** Change and Remove on a company's page. Removing offers Undo; its people stay clients. */
export function CompanyButtons({ slug, company }: { slug: string; company: CompanyDto }) {
  const t = useTranslations();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const set = (removed: boolean): void => {
    startTransition(async () => {
      const result = await setCompanyRemovedAction(slug, company.id, removed);
      if (result.status === 'error') {
        toast.failed(errorText(t, result.code));
        return;
      }
      if (removed) {
        toast.undoable(t('clients.companies.removed', { name: company.name }), {
          label: t('shell.actions.undo'),
          run: () => {
            set(false);
          },
        });
        router.push(`/studio/${slug}/clients/companies` as Route);
      } else {
        toast.done(t('clients.companies.restored', { name: company.name }));
        router.refresh();
      }
    });
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => {
          setEditing(true);
        }}
      >
        {t('clients.companies.edit')}
      </Button>
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => {
          set(true);
        }}
      >
        {t('clients.companies.remove')}
      </Button>
      {editing && (
        <CompanyDialog
          slug={slug}
          company={company}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}
