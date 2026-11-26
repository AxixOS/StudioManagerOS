'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeImportAction, surveyAction } from './actions.ts';

/** Counts what the old system holds. Nothing is written: the counts are shown first. */
export function SurveyButton({ slug, again }: { slug: string; again: boolean }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [code, setCode] = useState<string | undefined>();
  return (
    <div className="grid gap-2">
      <Button
        type="button"
        className="justify-self-start"
        variant={again ? 'outline' : 'default'}
        disabled={pending}
        onClick={() => {
          start(async () => {
            const result = await surveyAction(slug);
            setCode(result.status === 'error' ? result.code : undefined);
            router.refresh();
          });
        }}
      >
        {again ? t('migration.surveyAgain') : t('migration.survey')}
      </Button>
      {code !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, code)}
        </p>
      )}
    </div>
  );
}

/** Asks for the import of what was counted: a person approves exactly those counts. */
export function ImportButton({ slug, runId }: { slug: string; runId: string }) {
  const t = useTranslations();
  const router = useRouter();
  const flow = useProposal(slug);
  const facts = flow.proposal?.facts ?? {};
  return (
    <div className="grid gap-2">
      <Button
        type="button"
        className="justify-self-start"
        disabled={flow.pending}
        onClick={() => {
          flow.propose(() => proposeImportAction(slug, runId));
        }}
      >
        {t('migration.import')}
      </Button>
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('migration.confirm.title')}
        description={t('migration.confirm.description')}
        facts={Object.entries(facts).map(([kind, count]) => ({
          // The facts are named by kind, which the command chose: their words are looked up by it.
          label: (t as unknown as (key: string) => string)(`migration.kinds.${kind}`),
          value: count,
        }))}
        confirmLabel={t('migration.confirm.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('migration.started'));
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
