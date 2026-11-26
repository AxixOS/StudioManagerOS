'use client';

import { Button } from '@studio/ui/button';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { restoreInvitationAction, withdrawInvitationAction } from './actions.ts';

/**
 * Withdrawing an invitation can be taken back, so it happens at once and offers
 * an Undo, instead of asking "are you sure?" first (ADR 0018).
 */
export function WithdrawInvitation({
  slug,
  invitationId,
  email,
}: {
  slug: string;
  invitationId: string;
  email: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const restore = (): void => {
    startTransition(async () => {
      const result = await restoreInvitationAction(slug, invitationId);
      if (result.status === 'error') toast.failed(errorText(t, result.code));
      else toast.done(t('members.invitations.restored', { email }));
      router.refresh();
    });
  };

  const withdraw = (): void => {
    startTransition(async () => {
      const result = await withdrawInvitationAction(slug, invitationId);
      if (result.status === 'error') {
        toast.failed(errorText(t, result.code));
        return;
      }
      toast.undoable(t('members.invitations.withdrawn', { email }), {
        label: t('shell.actions.undo'),
        run: restore,
      });
      router.refresh();
    });
  };

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      aria-label={t('members.invitations.withdrawLabel', { email })}
      onClick={withdraw}
    >
      {t('members.invitations.withdraw')}
    </Button>
  );
}
