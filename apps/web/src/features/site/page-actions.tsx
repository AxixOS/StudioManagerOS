'use client';

import type { PageLineDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposePublishAction, proposeUnpublishAction } from './actions.ts';

/**
 * Publishing a page and taking it offline, each in two steps a person can see:
 * the button only asks, and the confirmation shows exactly which page, which
 * address and which version. Nothing changes for the public until "Approve".
 */
export function PageActions({ slug, page }: { slug: string; page: PageLineDto }) {
  const t = useTranslations();
  const flow = useProposal(slug);
  const [asked, setAsked] = useState<'publish' | 'unpublish'>('publish');

  const live = page.publishedVersion !== null;
  const hasNewer = page.latestVersion !== page.publishedVersion;
  const facts = flow.proposal?.facts ?? {};

  const ask = (what: 'publish' | 'unpublish'): void => {
    setAsked(what);
    flow.propose(() =>
      what === 'publish'
        ? proposePublishAction(slug, page.id, page.latestVersion)
        : proposeUnpublishAction(slug, page.id),
    );
  };

  const approve = (): void => {
    flow.approve(() => {
      toast.done(
        asked === 'publish'
          ? t('site.pages.published', { page: page.title })
          : t('site.pages.unpublished', { page: page.title }),
      );
    });
  };

  return (
    <div className="flex flex-wrap justify-end gap-2">
      {hasNewer && (
        <Button
          size="sm"
          disabled={flow.pending}
          aria-label={t('site.pages.publishLabel', { page: page.title })}
          onClick={() => {
            ask('publish');
          }}
        >
          {t('site.pages.publish')}
        </Button>
      )}
      {live && (
        <Button
          size="sm"
          variant="outline"
          disabled={flow.pending}
          aria-label={t('site.pages.unpublishLabel', { page: page.title })}
          onClick={() => {
            ask('unpublish');
          }}
        >
          {t('site.pages.unpublish')}
        </Button>
      )}
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="basis-full text-right text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}

      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={
          asked === 'publish'
            ? t('site.pages.confirmPublish.title')
            : t('site.pages.confirmUnpublish.title')
        }
        description={
          asked === 'publish'
            ? t('site.pages.confirmPublish.description')
            : t('site.pages.confirmUnpublish.description')
        }
        facts={[
          { label: t('site.pages.facts.page'), value: facts.page ?? '' },
          { label: t('site.pages.facts.address'), value: facts.address ?? '' },
          { label: t('site.pages.facts.version'), value: facts.version ?? '' },
          ...(asked === 'publish'
            ? [
                {
                  label: t('site.pages.facts.replaces'),
                  value:
                    (facts.replaces ?? '') === ''
                      ? t('site.pages.facts.replacesNothing')
                      : t('site.pages.facts.replacesVersion', { version: facts.replaces ?? '' }),
                },
                // The address is a redirect today. The page takes its place.
                ...((facts.endsRedirect ?? '') === ''
                  ? []
                  : [
                      {
                        label: t('site.pages.facts.endsRedirect'),
                        value: t('site.pages.facts.endsRedirectValue', {
                          to: facts.endsRedirect ?? '',
                        }),
                      },
                    ]),
              ]
            : // Other addresses lead to this page. They would end at "not found" with it.
              (facts.redirects ?? '0') === '0'
              ? []
              : [
                  {
                    label: t('site.pages.facts.redirects'),
                    value: t('site.pages.facts.redirectsValue', {
                      count: Number(facts.redirects),
                    }),
                  },
                ]),
        ]}
        confirmLabel={
          asked === 'publish'
            ? t('site.pages.confirmPublish.approve')
            : t('site.pages.confirmUnpublish.approve')
        }
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={approve}
        onCancel={() => {
          flow.dismiss(() => {
            toast.done(t('site.unchanged'));
          });
        }}
      />
    </div>
  );
}
