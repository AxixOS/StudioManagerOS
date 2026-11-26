'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeAssistantsAction } from './actions.ts';

/**
 * Whether the site's public MCP server answers AI assistants (ADR 0057, plan
 * decision 19: on by default). Changing it changes the live site, so it is a
 * proposal like the look.
 */
export function AssistantsSwitch({
  slug,
  answers,
  address,
  mayPublish,
}: {
  slug: string;
  answers: boolean;
  /** The server's address on the studio's site, or `null` while the site has no host. */
  address: string | null;
  mayPublish: boolean;
}) {
  const t = useTranslations();
  const flow = useProposal(slug);
  const next = flow.proposal?.facts.answers;
  return (
    <div className="grid gap-3">
      <p role="status" className="text-sm font-medium">
        {answers ? t('site.assistants.on') : t('site.assistants.off')}
      </p>
      {address !== null && (
        <p className="grid gap-1 text-sm">
          <span className="text-muted-foreground">{t('site.assistants.address')}</span>
          <code className="break-all">{address}</code>
        </p>
      )}
      {mayPublish && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={flow.pending}
            onClick={() => {
              flow.propose(() => proposeAssistantsAction(slug, !answers));
            }}
          >
            {answers ? t('site.assistants.turnOff') : t('site.assistants.turnOn')}
          </Button>
        </div>
      )}
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('site.assistants.title')}
        description={t('site.assistants.text')}
        facts={[
          {
            label: t('site.assistants.now'),
            value: next === 'on' ? t('site.assistants.values.on') : t('site.assistants.values.off'),
          },
        ]}
        confirmLabel={t('site.assistants.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('site.assistants.done'));
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </div>
  );
}
