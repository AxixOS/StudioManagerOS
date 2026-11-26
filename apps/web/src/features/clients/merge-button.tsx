'use client';

import { Button } from '@studio/ui/button';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { mergeClientsAction, unmergeAction } from './actions.ts';

interface Props {
  slug: string;
  survivor: { id: string; name: string };
  merged: { id: string; name: string };
}

/**
 * Merges one client into the one to keep. Nothing is lost: the one kept takes
 * only what it lacks, and the toast offers Undo (ADR 0046).
 */
export function MergeButton({ slug, survivor, merged }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      aria-label={`${merged.name}: ${t('clients.duplicates.merge', { into: survivor.name })}`}
      onClick={() => {
        startTransition(async () => {
          const result = await mergeClientsAction(slug, survivor.id, merged.id);
          if (result.status === 'error') {
            toast.failed(errorText(t, result.code));
            return;
          }
          toast.undoable(
            t('clients.duplicates.merged', { name: merged.name, into: survivor.name }),
            {
              label: t('shell.actions.undo'),
              run: () => {
                startTransition(async () => {
                  const undone = await unmergeAction(slug, result.mergeId);
                  if (undone.status === 'error') {
                    toast.failed(errorText(t, undone.code));
                    return;
                  }
                  toast.done(t('clients.detail.unmerged', { name: merged.name }));
                  router.refresh();
                });
              },
            },
          );
          router.refresh();
        });
      }}
    >
      {t('clients.duplicates.merge', { into: survivor.name })}
    </Button>
  );
}
