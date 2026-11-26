'use client';

import type { AssetDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useFormatter, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeEraseAction, restoreAction } from './actions.ts';

interface Props {
  slug: string;
  removed: readonly AssetDto[];
  /** The studio's time zone: "until 22 Nov" means that day where the studio is. */
  timeZone: string;
}

/**
 * The photographs a studio took out of its library. Each can be put back for a
 * week, and says until when. Erasing one now cannot be undone, so the button
 * only asks, and the confirmation shows which photograph it is (ADR 0035).
 */
export function RemovedList({ slug, removed, timeZone }: Props) {
  const t = useTranslations();
  const format = useFormatter();
  const router = useRouter();
  const flow = useProposal(slug);
  const [asked, setAsked] = useState<AssetDto>();
  const [restoring, startTransition] = useTransition();
  const pending = restoring || flow.pending;

  const day = (iso: string | null | undefined): string =>
    iso === null || iso === undefined || iso === ''
      ? ''
      : format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone });

  const restore = (asset: AssetDto): void => {
    startTransition(async () => {
      const result = await restoreAction(slug, asset.id);
      if (result.status === 'error') toast.failed(errorText(t, result.code));
      else toast.done(t('media.library.restored', { name: asset.fileName }));
      router.refresh();
    });
  };

  const facts = flow.proposal?.facts ?? {};

  return (
    <section aria-labelledby="removed-heading" className="grid gap-3">
      <h2 id="removed-heading" className="text-lg font-semibold">
        {t('media.removed.heading')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('media.removed.intro')}</p>
      <ul className="grid gap-2 text-sm">
        {removed.map((asset) => (
          <li
            key={asset.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2"
          >
            <div className="grid min-w-0 gap-0.5">
              <span className="truncate font-medium">{asset.fileName}</span>
              <span className="text-muted-foreground">
                {t('media.removed.until', { date: day(asset.erasedAfter) })}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                aria-label={t('media.removed.restoreLabel', { name: asset.fileName })}
                onClick={() => {
                  restore(asset);
                }}
              >
                {t('media.removed.restore')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                aria-label={t('media.removed.eraseLabel', { name: asset.fileName })}
                onClick={() => {
                  setAsked(asset);
                  flow.propose(() => proposeEraseAction(slug, asset.id));
                }}
              >
                {t('media.removed.erase')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}

      <ConfirmDialog
        open={flow.proposal !== undefined}
        tone="destructive"
        title={t('media.removed.confirm.title')}
        description={t('media.removed.confirm.description')}
        facts={[
          { label: t('media.removed.facts.file'), value: facts.file ?? '' },
          { label: t('media.removed.facts.removed'), value: day(facts.removed) },
          { label: t('media.removed.facts.otherwise'), value: day(facts.otherwise) },
        ]}
        confirmLabel={t('media.removed.confirm.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('media.removed.erasing', { name: asked?.fileName ?? '' }));
          });
        }}
        onCancel={() => {
          flow.dismiss(() => {
            toast.done(t('media.removed.kept'));
          });
        }}
      />
    </section>
  );
}
