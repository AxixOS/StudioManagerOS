'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { ExternalLink } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { previewLinkAction, proposePublishSiteAction } from './actions.ts';

interface Props {
  slug: string;
  /** The studio's time zone, for the day a preview link ends. */
  timeZone: string;
  mayEdit: boolean;
  mayPublish: boolean;
}

/**
 * What a studio does with its draft: look at it, then publish it. Looking
 * needs a link, because the studio's site is on its own address where nobody
 * is signed in. Publishing only asks: the confirmation shows the site and the
 * addresses, and nothing is public until "Approve".
 */
export function DraftActions({ slug, timeZone, mayEdit, mayPublish }: Props) {
  const t = useTranslations();
  const format = useFormatter();
  const flow = useProposal(slug);
  const [link, setLink] = useState<{ url: string; expiresAt: string }>();
  const [linkError, setLinkError] = useState<string>();
  const [making, startMaking] = useTransition();
  const facts = flow.proposal?.facts ?? {};

  const makeLink = (): void => {
    startMaking(async () => {
      const result = await previewLinkAction(slug);
      setLinkError(result.status === 'error' ? (result.code ?? 'unexpected') : undefined);
      setLink(result.link);
    });
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {link === undefined ? (
          <Button variant="outline" disabled={!mayEdit || making} onClick={makeLink}>
            {t('onboarding.result.preview.make')}
          </Button>
        ) : (
          <Button variant="outline" asChild>
            <a href={link.url} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden />
              {t('onboarding.result.preview.open')}
            </a>
          </Button>
        )}
        <Button
          disabled={!mayPublish || flow.pending}
          onClick={() => {
            flow.propose(() => proposePublishSiteAction(slug));
          }}
        >
          {t('onboarding.result.publish.button')}
        </Button>
      </div>

      {link !== undefined && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('onboarding.result.preview.note', {
            day: format.dateTime(new Date(link.expiresAt), { dateStyle: 'long', timeZone }),
          })}
        </p>
      )}
      {!mayEdit && (
        <p className="text-sm text-muted-foreground">
          {t('onboarding.result.preview.ownerOrTeam')}
        </p>
      )}
      {!mayPublish && (
        <p className="text-sm text-muted-foreground">{t('onboarding.result.publish.ownerOnly')}</p>
      )}
      {linkError !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, linkError)}
        </p>
      )}
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}

      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('onboarding.result.publish.title')}
        description={t('onboarding.result.publish.description')}
        facts={[
          { label: t('onboarding.result.publish.site'), value: facts.host ?? '' },
          { label: t('onboarding.result.publish.count'), value: facts.pages ?? '' },
          { label: t('onboarding.result.publish.addresses'), value: facts.addresses ?? '' },
        ]}
        confirmLabel={t('onboarding.result.publish.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve((approved) => {
            toast.done(t('onboarding.result.publish.done', { pages: Number(approved.pages ?? 0) }));
          });
        }}
        onCancel={() => {
          flow.dismiss(() => {
            toast.done(t('site.unchanged'));
          });
        }}
      />
    </div>
  );
}
