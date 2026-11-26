'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Field, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeQuestionnaireSendAction } from './actions.ts';

/**
 * Sends a questionnaire to one client (ADR 0058): a proposal the owner
 * approves, with one reminder 3 days before it closes.
 */
export function SendQuestionnaire({
  slug,
  questionnaireId,
  clients,
}: {
  slug: string;
  questionnaireId: string;
  clients: { id: string; name: string; email: string | null }[];
}) {
  const t = useTranslations();
  const locale = useLocale() === 'de' ? 'de' : 'en';
  const flow = useProposal(slug);
  const [clientId, setClientId] = useState('');
  const reachable = clients.filter((client) => client.email !== null);
  if (reachable.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('questionnaires.send.noClients')}</p>;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field id="send-client" label={t('questionnaires.send.client')}>
        <Select
          id="send-client"
          value={clientId}
          onChange={(event) => {
            setClientId(event.target.value);
          }}
        >
          <option value="" disabled>
            {t('questionnaires.send.choose')}
          </option>
          {reachable.map((client) => (
            <option key={client.id} value={client.id}>
              {`${client.name} (${client.email ?? ''})`}
            </option>
          ))}
        </Select>
      </Field>
      <Button
        type="button"
        disabled={clientId === '' || flow.pending}
        onClick={() => {
          flow.propose(() =>
            proposeQuestionnaireSendAction(slug, questionnaireId, clientId, locale),
          );
        }}
      >
        {t('questionnaires.send.open')}
      </Button>
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('questionnaires.send.title')}
        description={t('questionnaires.send.text')}
        facts={[
          {
            label: t('questionnaires.send.questionnaire'),
            value: flow.proposal?.facts.questionnaire ?? '',
          },
          {
            label: t('questionnaires.send.questions'),
            value: flow.proposal?.facts.questions ?? '',
          },
          { label: t('questionnaires.send.to'), value: flow.proposal?.facts.to ?? '' },
          { label: t('questionnaires.send.lastDay'), value: flow.proposal?.facts.lastDay ?? '' },
        ]}
        confirmLabel={t('questionnaires.send.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('questionnaires.send.done'));
            setClientId('');
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </div>
  );
}
