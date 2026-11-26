'use client';

import type { FieldKey } from '@studio/core/contracts';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Field, fieldDescription, Input, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeContractSendAction, updateContractAction } from './actions.ts';

export interface DraftField {
  key: FieldKey;
  typed: string | null;
  known: string | null;
}

/**
 * A contract that was not sent yet (ADR 0058): its title and text, and a field
 * for each value it names, showing what the app knows and taking what the
 * studio types over it. Saving draws the preview again on the server; sending
 * is a proposal the owner approves, and fixes what it says from then on.
 */
export function ContractEditor({
  slug,
  contract,
  fields,
  mayEdit,
  maySend,
  sendable,
}: {
  slug: string;
  contract: { id: string; title: string; body: string; appointmentId: string | null };
  fields: DraftField[];
  mayEdit: boolean;
  maySend: boolean;
  /** Nothing keeps it from being sent: every field it names has a value. */
  sendable: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const flow = useProposal(slug);
  const titleError = fieldText(t, state.fields?.title);
  return (
    <div className="grid gap-4">
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          startTransition(async () => {
            const next = await updateContractAction(slug, contract.id, form);
            setState(next);
            if (next.status === 'done') {
              toast.done(t('contracts.editor.saved'));
              router.refresh();
            }
          });
        }}
      >
        <input type="hidden" name="appointmentId" value={contract.appointmentId ?? ''} />
        <Field id="contract-title" label={t('contracts.editor.title')} error={titleError}>
          <Input
            id="contract-title"
            name="title"
            maxLength={160}
            defaultValue={contract.title}
            disabled={!mayEdit}
            aria-invalid={titleError !== undefined}
            aria-describedby={fieldDescription('contract-title', undefined, titleError)}
          />
        </Field>
        {fields.length > 0 && (
          <fieldset className="grid gap-3 rounded-lg border p-4">
            <legend className="px-1 text-sm font-medium">{t('contracts.editor.values')}</legend>
            <p className="text-sm text-muted-foreground">{t('contracts.editor.valuesIntro')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((field) => {
                const id = `field-${field.key}`;
                const hint =
                  field.known === null
                    ? t('contracts.editor.nothingKnown')
                    : t('contracts.editor.known', { value: field.known });
                return (
                  <Field
                    key={field.key}
                    id={id}
                    label={t(`contracts.fields.${field.key}`)}
                    hint={hint}
                  >
                    <Input
                      id={id}
                      name={`field:${field.key}`}
                      maxLength={300}
                      defaultValue={field.typed ?? ''}
                      disabled={!mayEdit || field.key === 'today'}
                      aria-describedby={fieldDescription(id, hint, undefined)}
                    />
                  </Field>
                );
              })}
            </div>
          </fieldset>
        )}
        <Field
          id="contract-body"
          label={t('contracts.editor.body')}
          hint={t('contracts.template.bodyHint')}
        >
          <Textarea
            id="contract-body"
            name="body"
            rows={14}
            defaultValue={contract.body}
            disabled={!mayEdit}
            className="font-mono text-sm"
            aria-describedby={fieldDescription(
              'contract-body',
              t('contracts.template.bodyHint'),
              undefined,
            )}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          {mayEdit && (
            <Button type="submit" variant="outline" disabled={pending}>
              {t('contracts.editor.save')}
            </Button>
          )}
          {maySend && (
            <Button
              type="button"
              disabled={pending || flow.pending || !sendable}
              onClick={() => {
                flow.propose(() => proposeContractSendAction(slug, contract.id));
              }}
            >
              {t('contracts.send.open')}
            </Button>
          )}
          {state.status === 'error' && titleError === undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {errorText(t, state.code)}
            </p>
          )}
          {flow.proposal === undefined && flow.errorCode !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {errorText(t, flow.errorCode)}
            </p>
          )}
        </div>
      </form>
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('contracts.send.title')}
        description={t('contracts.send.text')}
        facts={[
          { label: t('contracts.send.contract'), value: flow.proposal?.facts.contract ?? '' },
          { label: t('contracts.send.to'), value: flow.proposal?.facts.to ?? '' },
          { label: t('contracts.send.lastDay'), value: flow.proposal?.facts.lastDay ?? '' },
        ]}
        confirmLabel={t('contracts.send.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('contracts.send.done'));
            router.refresh();
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </div>
  );
}
