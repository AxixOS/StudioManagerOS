'use client';

import type { ClientDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { toast } from '@studio/ui/toaster';
import { Plus } from 'lucide-react';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { removeClientAction, restoreClientAction, unmergeAction } from './actions.ts';
import { ClientDialog, type Option } from './client-dialog.tsx';

interface Choices {
  slug: string;
  companies: readonly Option[];
  sources: readonly Option[];
}

/** "Add a client", on the list. */
export function AddClient({ slug, companies, sources }: Choices) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        <Plus aria-hidden="true" />
        {t('clients.add')}
      </Button>
      {open && (
        <ClientDialog
          slug={slug}
          client={null}
          companies={companies}
          sources={sources}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** Puts a removed client back, from the list of what was removed. */
export function RestoreClient({ slug, client }: { slug: string; client: ClientDto }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          const result = await restoreClientAction(slug, client.id);
          if (result.status === 'error') {
            toast.failed(errorText(t, result.code));
            return;
          }
          toast.done(t('clients.removed.restored', { name: client.name }));
          router.refresh();
        });
      }}
    >
      {t('clients.removed.restore', { name: client.name })}
    </Button>
  );
}

/** Change and Remove on a client's page. Removing offers Undo. */
export function ClientButtons({
  slug,
  client,
  companies,
  sources,
}: Choices & { client: ClientDto }) {
  const t = useTranslations();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();

  const restore = (): void => {
    startTransition(async () => {
      const result = await restoreClientAction(slug, client.id);
      if (result.status === 'error') {
        toast.failed(errorText(t, result.code));
        return;
      }
      toast.done(t('clients.removed.restored', { name: client.name }));
      router.push(`/studio/${slug}/clients/${client.id}` as Route);
    });
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => {
          setEditing(true);
        }}
      >
        {t('clients.detail.edit')}
      </Button>
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            const result = await removeClientAction(slug, client.id);
            if (result.status === 'error') {
              toast.failed(errorText(t, result.code));
              return;
            }
            toast.undoable(t('clients.detail.removed', { name: client.name }), {
              label: t('shell.actions.undo'),
              run: restore,
            });
            router.push(`/studio/${slug}/clients` as Route);
          });
        }}
      >
        {t('clients.detail.remove')}
      </Button>
      {editing && (
        <ClientDialog
          slug={slug}
          client={client}
          companies={companies}
          sources={sources}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

/** Undoes a merge into this client: both are clients of their own again. */
export function UndoMerge({
  slug,
  mergeId,
  name,
}: {
  slug: string;
  mergeId: string;
  name: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          const result = await unmergeAction(slug, mergeId);
          if (result.status === 'error') {
            toast.failed(errorText(t, result.code));
            return;
          }
          toast.done(t('clients.detail.unmerged', { name }));
          router.refresh();
        });
      }}
    >
      {t('clients.detail.undoMerge', { name })}
    </Button>
  );
}
