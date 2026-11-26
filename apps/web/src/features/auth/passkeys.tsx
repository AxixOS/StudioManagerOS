'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { KeyRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { authClient } from './auth-client.ts';

export interface PasskeySummary {
  id: string;
  /** Already formatted for the reader. */
  addedOn: string;
}

/**
 * A person's passkeys. Adding one runs the browser's own ceremony. Removing one
 * cannot be undone, so it asks first, in our own dialog and never in the
 * browser's (non-negotiable 12).
 */
export function Passkeys({ passkeys }: { passkeys: PasskeySummary[] }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [removing, setRemoving] = useState<PasskeySummary>();

  const add = (): void => {
    startTransition(async () => {
      const result = await authClient.passkey.addPasskey();
      if (result.error !== null) {
        toast.failed(t('auth.account.passkeys.failed'));
        return;
      }
      toast.done(t('auth.account.passkeys.added'));
      router.refresh();
    });
  };

  const remove = (): void => {
    if (removing === undefined) return;
    const { id } = removing;
    startTransition(async () => {
      await authClient.passkey.deletePasskey({ id });
      setRemoving(undefined);
      toast.done(t('auth.account.passkeys.removed'));
      router.refresh();
    });
  };

  return (
    <div className="grid gap-4">
      {passkeys.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('auth.account.passkeys.none')}</p>
      ) : (
        <ul className="grid gap-2">
          {passkeys.map((passkey) => (
            <li
              key={passkey.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
            >
              <span className="flex items-center gap-2">
                <KeyRound aria-hidden className="size-4 text-muted-foreground" />
                {t('auth.account.passkeys.addedOn', { date: passkey.addedOn })}
              </span>
              <Button
                variant="outline"
                size="sm"
                aria-label={t('auth.account.passkeys.removeLabel', { date: passkey.addedOn })}
                onClick={() => {
                  setRemoving(passkey);
                }}
              >
                {t('auth.account.passkeys.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button onClick={add} disabled={pending} aria-busy={pending}>
          <KeyRound aria-hidden />
          {t('auth.account.passkeys.add')}
        </Button>
      </div>

      <ConfirmDialog
        open={removing !== undefined}
        title={t('auth.account.passkeys.confirm.title')}
        description={t('auth.account.passkeys.confirm.description')}
        confirmLabel={t('auth.account.passkeys.confirm.approve')}
        cancelLabel={t('shell.actions.cancel')}
        tone="destructive"
        pending={pending}
        onConfirm={remove}
        onCancel={() => {
          setRemoving(undefined);
        }}
      />
    </div>
  );
}
