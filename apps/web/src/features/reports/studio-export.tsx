'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeStudioExportAction } from './actions.ts';

/**
 * Writes out all of the studio's data (ADR 0060): a proposal the owner
 * approves, then a job writes the file and the page lists it to download.
 */
export function StudioExport({ slug }: { slug: string }) {
  const t = useTranslations();
  const flow = useProposal(slug);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        disabled={flow.pending}
        onClick={() => {
          flow.propose(() => proposeStudioExportAction(slug));
        }}
      >
        {t('reports.data.open')}
      </Button>
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="w-full text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('reports.data.title')}
        description={t('reports.data.text')}
        facts={[{ label: t('reports.data.days'), value: flow.proposal?.facts.days ?? '' }]}
        confirmLabel={t('reports.data.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('reports.data.done'));
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </div>
  );
}
