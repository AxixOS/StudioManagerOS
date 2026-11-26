'use client';

import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input, Select, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { Plus } from 'lucide-react';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { addLeadAction } from './actions.ts';

const LINES = ['email', 'phone', 'companyName'] as const;
const LINE_LABEL = {
  email: 'leads.add.email',
  phone: 'leads.add.phone',
  companyName: 'leads.add.company',
} as const;

/** "Type in an enquiry": one that came by telephone, by email or in person. */
export function AddLead({
  slug,
  sources,
}: {
  slug: string;
  sources: readonly { id: string; name: string }[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const problem = (name: string): string | undefined => fieldText(t, problems[name]);
  const nameError = problem('name');
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        <Plus aria-hidden="true" />
        {t('leads.add.open')}
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next && !pending) setOpen(false);
          }}
        >
          <DialogContent>
            <DialogHeader title={t('leads.add.title')} description={t('leads.add.description')} />
            <form
              className="grid gap-4"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                startTransition(async () => {
                  const result = await addLeadAction(slug, form);
                  if (result.status === 'error') {
                    setProblems(result.fields ?? {});
                    setFormError(
                      Object.keys(result.fields ?? {}).length === 0
                        ? errorText(t, result.code)
                        : undefined,
                    );
                    return;
                  }
                  toast.done(t('leads.add.done'));
                  router.push(`/studio/${slug}/leads/${result.leadId}` as Route);
                });
              }}
            >
              <Field id="lead-name" label={t('leads.add.name')} error={nameError}>
                <Input
                  id="lead-name"
                  name="name"
                  maxLength={200}
                  autoComplete="off"
                  aria-invalid={nameError !== undefined}
                  aria-describedby={fieldDescription('lead-name', undefined, nameError)}
                />
              </Field>
              {LINES.map((line) => {
                const id = `lead-${line}`;
                const error = problem(line);
                return (
                  <Field key={line} id={id} label={t(LINE_LABEL[line])} error={error}>
                    <Input
                      id={id}
                      name={line}
                      autoComplete="off"
                      type={line === 'email' ? 'email' : line === 'phone' ? 'tel' : 'text'}
                      aria-invalid={error !== undefined}
                      aria-describedby={fieldDescription(id, undefined, error)}
                    />
                  </Field>
                );
              })}
              <Field id="lead-source" label={t('leads.add.source')}>
                <Select id="lead-source" name="leadSourceId" defaultValue="">
                  <option value="">{t('leads.detail.noSource')}</option>
                  {sources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="lead-message" label={t('leads.add.message')}>
                <Textarea id="lead-message" name="message" rows={4} maxLength={5000} />
              </Field>
              {formError !== undefined && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {formError}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setOpen(false);
                  }}
                >
                  {t('shell.actions.cancel')}
                </Button>
                <Button type="submit" disabled={pending} aria-busy={pending}>
                  {t('shell.actions.save')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
