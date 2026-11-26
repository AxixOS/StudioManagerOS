'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { onStudioClock } from '@/features/site/studio-clock.ts';
import { proposeBookAction } from './actions.ts';

/**
 * Books the time an AI assistant asked for on the studio's site (ADR 0057).
 * The request is only an enquiry; this is a proposal a person approves, and
 * the time is checked again when it is approved, because it may have gone.
 */
export function BookAsked({
  slug,
  leadId,
  timeZone,
}: {
  slug: string;
  leadId: string;
  timeZone: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const flow = useProposal(slug);
  const facts = flow.proposal?.facts ?? {};
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        disabled={flow.pending}
        onClick={() => {
          flow.propose(() => proposeBookAction(slug, leadId));
        }}
      >
        {t('leads.book.open')}
      </Button>
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="w-full text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('leads.book.title')}
        description={t('leads.book.text')}
        facts={[
          { label: t('leads.book.who'), value: `${facts.name ?? ''} · ${facts.email ?? ''}` },
          { label: t('leads.book.type'), value: facts.type ?? '' },
          {
            label: t('leads.book.starts'),
            value: facts.starts === undefined ? '' : onStudioClock(facts.starts, locale, timeZone),
          },
          { label: t('leads.book.minutes'), value: facts.minutes ?? '' },
        ]}
        confirmLabel={t('leads.book.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('leads.book.done'));
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </div>
  );
}
