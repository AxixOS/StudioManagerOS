'use client';

import { formatMoney } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import type { Route } from 'next';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeIssueAction, removeDocumentAction } from './actions.ts';
import { problemText } from './problem-text.ts';

/**
 * Issuing a draft (ADR 0008): the list of what still stops it, then a proposal
 * whose preview says the number it will most likely get, the client and the
 * total, and which a person approves. Once issued it can never change.
 */
export function IssueDraft({
  slug,
  documentId,
  kind,
  currency,
  updatedAt,
  dirty,
  problems,
}: {
  slug: string;
  documentId: string;
  kind: 'invoice' | 'quote' | 'credit_note';
  currency: string;
  updatedAt: string;
  dirty: boolean;
  problems: readonly { path: string; code: string }[];
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const flow = useProposal(slug);
  const [removing, startRemoving] = useTransition();
  const facts = flow.proposal?.facts ?? {};
  const total = Number((facts.total ?? '0').split(' ')[0]);
  const issueLabel =
    kind === 'invoice'
      ? t('invoicing.issue.invoice')
      : kind === 'quote'
        ? t('invoicing.issue.quote')
        : t('invoicing.issue.creditNote');
  const blocked = problems.length > 0 || dirty;

  return (
    <section className="grid gap-3 rounded-lg border p-4" aria-labelledby="issue-heading">
      <h2 id="issue-heading" className="text-base font-medium">
        {t('invoicing.issue.heading')}
      </h2>
      {problems.length > 0 ? (
        <>
          <p className="text-sm text-muted-foreground">{t('invoicing.issue.notYet')}</p>
          <ul className="grid list-disc gap-1 pl-5 text-sm">
            {problems.map((problem) => (
              <li key={`${problem.path}-${problem.code}`}>{problemText(t, problem.code)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {dirty ? t('invoicing.issue.saveFirst') : t('invoicing.issue.ready')}
        </p>
      )}
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={blocked || flow.pending}
          aria-busy={flow.pending}
          onClick={() => {
            flow.propose(() => proposeIssueAction(slug, documentId, updatedAt));
          }}
        >
          {issueLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={removing}
          onClick={() => {
            startRemoving(async () => {
              const result = await removeDocumentAction(slug, documentId, true);
              if (result.status === 'error') {
                toast.done(errorText(t, result.code));
                return;
              }
              toast.undoable(t('invoicing.issue.removed'), {
                label: t('invoicing.editor.undo'),
                run: () => {
                  void removeDocumentAction(slug, documentId, false).then(() => {
                    router.push(`/studio/${slug}/invoices/${documentId}` as Route);
                  });
                },
              });
              router.push(`/studio/${slug}/invoices` as Route);
            });
          }}
        >
          {t('invoicing.issue.remove')}
        </Button>
      </div>
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('invoicing.issue.confirmTitle')}
        description={t('invoicing.issue.confirmText')}
        facts={[
          { label: t('invoicing.issue.number'), value: facts.number ?? '' },
          { label: t('invoicing.issue.client'), value: facts.client ?? '' },
          {
            label: t('invoicing.issue.total'),
            value: formatMoney(total, currency, locale, { cents: 'always' }),
          },
        ]}
        confirmLabel={t('invoicing.issue.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={
          flow.proposal !== undefined && flow.errorCode !== undefined
            ? errorText(t, flow.errorCode)
            : undefined
        }
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('invoicing.issue.done'));
            router.refresh();
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </section>
  );
}
