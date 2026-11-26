'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeClientEraseAction } from './actions.ts';

/**
 * Erases a client on their request (ADR 0060): a proposal that names whom,
 * and says what stays, the issued documents and payments the law keeps.
 * Nothing is erased before the owner approves it.
 */
export function EraseClient({ slug, clientId }: { slug: string; clientId: string }) {
  const t = useTranslations();
  const flow = useProposal(slug);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant="destructive"
        disabled={flow.pending}
        onClick={() => {
          flow.propose(() => proposeClientEraseAction(slug, clientId));
        }}
      >
        {t('reports.erase.open')}
      </Button>
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="w-full text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('reports.erase.title')}
        description={t('reports.erase.text')}
        facts={[
          { label: t('reports.erase.name'), value: flow.proposal?.facts.name ?? '' },
          { label: t('reports.erase.email'), value: flow.proposal?.facts.email ?? '' },
        ]}
        confirmLabel={t('reports.erase.approve')}
        cancelLabel={t('shell.actions.cancel')}
        tone="destructive"
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('reports.erase.done'));
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </div>
  );
}
