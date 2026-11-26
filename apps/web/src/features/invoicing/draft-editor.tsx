'use client';

import { Button } from '@studio/ui/button';
import { Field, Input, Select, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { saveDocumentAction, type TypedDraft, type TypedLine } from './actions.ts';
import { DraftLines } from './draft-lines.tsx';
import { IssueDraft } from './issue-draft.tsx';
import { problemText } from './problem-text.ts';

/**
 * A draft invoice, quote or credit note, changed freely and saved by hand.
 * Beside it the page shows the document as it would read, drawn by the one
 * renderer. What stops it being issued is listed; once nothing does and
 * nothing is unsaved, it can be issued.
 */
export function DraftEditor({
  slug,
  documentId,
  kind,
  currency,
  updatedAt,
  initial,
  clients,
  rates,
  studioTaxMode,
  problems,
  services,
}: {
  slug: string;
  documentId: string;
  kind: 'invoice' | 'quote' | 'credit_note';
  currency: string;
  updatedAt: string;
  initial: TypedDraft;
  clients: readonly { id: string; name: string }[];
  rates: readonly number[];
  studioTaxMode: 'standard' | 'small_business';
  problems: readonly { path: string; code: string }[];
  services: readonly { id: string; name: string; unitPrice: string }[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [draft, setDraft] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [fields, setFields] = useState<Record<string, string | undefined>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<TypedDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setDirty(true);
  };
  const lines = (next: TypedLine[], removed?: { line: TypedLine; at: number }) => {
    set({ lines: next });
    if (removed !== undefined) {
      toast.undoable(t('invoicing.editor.lineRemoved'), {
        label: t('invoicing.editor.undo'),
        run: () => {
          setDraft((current) => {
            const back = [...current.lines];
            back.splice(removed.at, 0, removed.line);
            return { ...current, lines: back };
          });
        },
      });
    }
  };
  const field = (code: string | undefined) =>
    code === undefined ? undefined : problemText(t, code);
  const charged = draft.taxMode === 'standard';

  return (
    <div className="grid gap-6">
      <form
        className="grid gap-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const result = await saveDocumentAction(slug, documentId, currency, draft);
            if (result.status === 'error') {
              setFields(result.fields ?? {});
              setFormError(
                Object.keys(result.fields ?? {}).length === 0
                  ? errorText(t, result.code)
                  : t('invoicing.editor.checkFields'),
              );
              return;
            }
            setFields({});
            setFormError(undefined);
            setDirty(false);
            toast.done(t('invoicing.editor.saved'));
            router.refresh();
          });
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="document-client" label={t('invoicing.editor.client')}>
            <Select
              id="document-client"
              value={draft.clientId ?? ''}
              onChange={(event) => {
                set({ clientId: event.target.value === '' ? null : event.target.value });
              }}
            >
              <option value="">{t('invoicing.editor.noClient')}</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="document-locale" label={t('invoicing.editor.language')}>
            <Select
              id="document-locale"
              value={draft.locale}
              onChange={(event) => {
                set({ locale: event.target.value === 'en' ? 'en' : 'de' });
              }}
            >
              <option value="de">{t('invoicing.editor.german')}</option>
              <option value="en">{t('invoicing.editor.english')}</option>
            </Select>
          </Field>
          <Field id="document-from" label={t('invoicing.editor.serviceFrom')}>
            <Input
              id="document-from"
              type="date"
              value={draft.serviceFrom}
              onChange={(event) => {
                set({ serviceFrom: event.target.value });
              }}
            />
          </Field>
          <Field
            id="document-until"
            label={t('invoicing.editor.serviceUntil')}
            hint={t('invoicing.editor.serviceUntilHint')}
          >
            <Input
              id="document-until"
              type="date"
              value={draft.serviceUntil}
              aria-describedby="document-until-hint"
              onChange={(event) => {
                set({ serviceUntil: event.target.value });
              }}
            />
          </Field>
          {kind === 'quote' && (
            <Field id="document-valid" label={t('invoicing.editor.validUntil')}>
              <Input
                id="document-valid"
                type="date"
                value={draft.validUntil}
                onChange={(event) => {
                  set({ validUntil: event.target.value });
                }}
              />
            </Field>
          )}
          {studioTaxMode === 'standard' && (
            <Field id="document-tax" label={t('invoicing.editor.tax')}>
              <Select
                id="document-tax"
                value={draft.taxMode}
                onChange={(event) => {
                  set({
                    taxMode:
                      event.target.value === 'reverse_charge' ? 'reverse_charge' : 'standard',
                  });
                }}
              >
                <option value="standard">{t('invoicing.editor.taxStandard')}</option>
                <option value="reverse_charge">{t('invoicing.editor.taxReverse')}</option>
              </Select>
            </Field>
          )}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {charged && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={draft.pricesIncludeTax}
                onChange={(event) => {
                  set({ pricesIncludeTax: event.target.checked });
                }}
              />
              {t('invoicing.editor.pricesIncludeTax')}
            </label>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={draft.showCompany}
              onChange={(event) => {
                set({ showCompany: event.target.checked });
              }}
            />
            {t('invoicing.editor.showCompany')}
          </label>
        </div>

        <DraftLines
          lines={draft.lines}
          onChange={lines}
          rates={rates}
          charged={charged}
          locale={draft.locale}
          problems={fields}
          services={services}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="document-discount"
            label={t('invoicing.editor.discount')}
            error={field(fields.discount)}
          >
            <Input
              id="document-discount"
              value={draft.discount}
              inputMode="decimal"
              aria-invalid={fields.discount !== undefined}
              aria-describedby={
                fields.discount === undefined ? undefined : 'document-discount-error'
              }
              onChange={(event) => {
                set({ discount: event.target.value });
              }}
            />
          </Field>
          <Field id="document-note" label={t('invoicing.editor.note')}>
            <Textarea
              id="document-note"
              rows={3}
              maxLength={2000}
              value={draft.note}
              onChange={(event) => {
                set({ note: event.target.value });
              }}
            />
          </Field>
        </div>

        {formError !== undefined && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {formError}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {t('invoicing.editor.save')}
          </Button>
          {dirty && (
            <span className="text-sm text-muted-foreground">{t('invoicing.editor.unsaved')}</span>
          )}
        </div>
      </form>

      <IssueDraft
        slug={slug}
        documentId={documentId}
        kind={kind}
        currency={currency}
        updatedAt={updatedAt}
        dirty={dirty}
        problems={problems}
      />
    </div>
  );
}
