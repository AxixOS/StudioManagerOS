'use client';

import { Button } from '@studio/ui/button';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { addStartersAction, archiveTemplateAction } from './actions.ts';

/** Copies the platform's starter templates into the studio. */
export function AddStarters({ slug }: { slug: string }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          const done = await addStartersAction(slug);
          if (done.status === 'done') {
            toast.done(t('contracts.templates.added'));
            router.refresh();
          } else {
            toast.failed(errorText(t, done.code));
          }
        });
      }}
    >
      {t('contracts.templates.addStarters')}
    </Button>
  );
}

/** Archives a template, with Undo; or brings an archived one back. */
export function ArchiveTemplate({
  slug,
  id,
  archived,
}: {
  slug: string;
  id: string;
  archived: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const change = (to: boolean) => {
    startTransition(async () => {
      const done = await archiveTemplateAction(slug, id, to);
      if (done.status !== 'done') {
        toast.failed(errorText(t, done.code));
        return;
      }
      router.refresh();
      if (to) {
        toast.undoable(t('contracts.templates.archivedDone'), {
          label: t('shell.actions.undo'),
          run: () => {
            change(false);
          },
        });
      }
    });
  };
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() => {
        change(!archived);
      }}
    >
      {archived ? t('contracts.templates.restore') : t('contracts.templates.archive')}
    </Button>
  );
}
