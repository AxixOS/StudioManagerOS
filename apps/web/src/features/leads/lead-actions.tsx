'use client';

import type { LeadDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import {
  checkConvertAction,
  convertLeadAction,
  setLeadStatusAction,
  setLeadSuspectAction,
  type ConvertCheck,
} from './actions.ts';
import { VIEW_LABEL } from './words.ts';

interface Props {
  slug: string;
  lead: LeadDto;
  mayEdit: boolean;
  mayConvert: boolean;
}

/**
 * What a person can do with one enquiry: move it along, say whether it is
 * spam, and make it a client. Each change says where the enquiry went.
 */
export function LeadActions({ slug, lead, mayEdit, mayConvert }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [converting, setConverting] = useState(false);

  const move = (status: 'new' | 'contacted' | 'archived'): void => {
    startTransition(async () => {
      const result = await setLeadStatusAction(slug, lead.id, status);
      if (result.status === 'error') {
        toast.failed(errorText(t, result.code));
        return;
      }
      toast.done(t('leads.actions.moved', { view: t(VIEW_LABEL[status]) }));
      router.refresh();
    });
  };

  const mark = (suspect: boolean): void => {
    startTransition(async () => {
      const result = await setLeadSuspectAction(slug, lead.id, suspect);
      if (result.status === 'error') {
        toast.failed(errorText(t, result.code));
        return;
      }
      toast.done(
        t('leads.actions.moved', {
          view: t(
            suspect
              ? VIEW_LABEL.suspect
              : VIEW_LABEL[lead.status === 'converted' ? 'converted' : lead.status],
          ),
        }),
      );
      router.refresh();
    });
  };

  if (lead.status === 'converted' || !mayEdit) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {mayConvert && (
        <Button
          disabled={pending}
          onClick={() => {
            setConverting(true);
          }}
        >
          {t('leads.actions.convert')}
        </Button>
      )}
      {lead.status === 'new' && (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            move('contacted');
          }}
        >
          {t('leads.actions.contacted')}
        </Button>
      )}
      {lead.status === 'archived' || lead.status === 'contacted' ? (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            move('new');
          }}
        >
          {t('leads.actions.reopen')}
        </Button>
      ) : null}
      {lead.status !== 'archived' && (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            move('archived');
          }}
        >
          {t('leads.actions.archive')}
        </Button>
      )}
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() => {
          mark(!lead.suspect);
        }}
      >
        {lead.suspect ? t('leads.actions.notSpam') : t('leads.actions.spam')}
      </Button>
      {converting && (
        <ConvertDialog
          slug={slug}
          lead={lead}
          onClose={() => {
            setConverting(false);
          }}
        />
      )}
    </div>
  );
}

/** Asks which company, says which client and company that leads to, and only then converts. */
function ConvertDialog({
  slug,
  lead,
  onClose,
}: {
  slug: string;
  lead: LeadDto;
  onClose: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [company, setCompany] = useState(lead.companyName ?? '');
  const [check, setCheck] = useState<ConvertCheck>();
  const [error, setError] = useState<{ code: string; field?: string }>();
  const [pending, startTransition] = useTransition();

  // What converting would do, asked again a moment after the company stops changing.
  useEffect(() => {
    const timer = setTimeout(() => {
      void checkConvertAction(slug, lead.id, company).then(setCheck);
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [slug, lead.id, company]);

  const companyError = error?.field === undefined ? undefined : fieldText(t, error.field);
  const hint = t('leads.convert.companyHint');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader
          title={t('leads.convert.title', { name: lead.name })}
          description={t('leads.convert.description')}
        />
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const result = await convertLeadAction(slug, lead.id, company);
              if (result.status === 'error') {
                const field = result.fields?.companyName;
                setError(
                  field === undefined
                    ? { code: result.code ?? 'unexpected' }
                    : { code: result.code ?? 'unexpected', field },
                );
                return;
              }
              toast.done(t('leads.convert.done', { name: result.name }));
              router.push(`/studio/${slug}/clients/${result.clientId}` as Route);
            });
          }}
        >
          <Field
            id="convert-company"
            label={t('leads.convert.company')}
            hint={hint}
            error={companyError}
          >
            <Input
              id="convert-company"
              value={company}
              maxLength={200}
              autoComplete="off"
              onChange={(event) => {
                setCheck(undefined);
                setCompany(event.target.value);
              }}
              aria-invalid={companyError !== undefined}
              aria-describedby={fieldDescription('convert-company', hint, companyError)}
            />
          </Field>
          <div
            role="status"
            aria-live="polite"
            className="grid gap-1 rounded-md border bg-muted p-4 text-sm"
          >
            {check === undefined ? (
              <span>{t('leads.convert.checking')}</span>
            ) : check.status === 'error' ? (
              <span>{errorText(t, check.code)}</span>
            ) : (
              <>
                <span>
                  {check.client.isNew
                    ? t('leads.convert.newClient', { name: check.client.name })
                    : t('leads.convert.knownClient', { name: check.client.name })}
                </span>
                <span>
                  {check.company === null
                    ? t('leads.convert.noCompany')
                    : check.company.isNew
                      ? t('leads.convert.newCompany', { name: check.company.name })
                      : t('leads.convert.knownCompany', { name: check.company.name })}
                </span>
              </>
            )}
          </div>
          {error !== undefined && error.field === undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {errorText(t, error.code)}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              {t('shell.actions.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={pending || check?.status !== 'done'}
              aria-busy={pending}
            >
              {t('leads.convert.confirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
