'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import type { FormState } from '@/features/shell/form-state.ts';
import { approveProposalAction, dismissProposalAction } from '@/features/shell/proposal-actions.ts';
import type { ProposalToConfirm } from '@/features/shell/proposal.ts';
import { proposeInvitationAction } from './actions.ts';

const ROLES = ['staff', 'assistant', 'owner'] as const;

/**
 * Inviting a colleague, in two steps a person can see:
 *   1. the form, which only stores a proposal
 *   2. the confirmation, which shows exactly what will be sent
 * Nothing leaves until "Approve & send".
 */
export function InviteColleague({ slug }: { slug: string }) {
  const t = useTranslations();
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [formState, setFormState] = useState<FormState>({ status: 'idle' });
  const [proposal, setProposal] = useState<ProposalToConfirm>();
  const [approvalError, setApprovalError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const fieldError = (name: string): string | undefined =>
    formState.status === 'error' ? fieldText(t, formState.fields?.[name]) : undefined;
  const formError =
    formState.status === 'error' && Object.keys(formState.fields ?? {}).length === 0
      ? errorText(t, formState.code)
      : undefined;

  const propose = (form: FormData): void => {
    startTransition(async () => {
      const next = await proposeInvitationAction(slug, { status: 'idle' }, form);
      setFormState(next);
      if (next.proposal !== undefined) {
        setFormOpen(false);
        setApprovalError(undefined);
        setProposal(next.proposal);
      }
    });
  };

  const approve = (): void => {
    if (proposal === undefined) return;
    startTransition(async () => {
      const result = await approveProposalAction(slug, proposal.id);
      if (result.status === 'error') {
        setApprovalError(errorText(t, result.code));
        return;
      }
      toast.done(t('members.invite.sent', { email: proposal.facts.recipient ?? '' }));
      setProposal(undefined);
      setFormState({ status: 'idle' });
      router.refresh();
    });
  };

  const dismiss = (): void => {
    if (proposal === undefined) return;
    const { id } = proposal;
    setProposal(undefined);
    startTransition(async () => {
      await dismissProposalAction(slug, id);
      toast.done(t('members.invite.dismissed'));
    });
  };

  return (
    <>
      <Button
        onClick={() => {
          setFormState({ status: 'idle' });
          setFormOpen(true);
        }}
      >
        <UserPlus aria-hidden />
        {t('members.invite.open')}
      </Button>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader
            title={t('members.invite.heading')}
            description={t('members.invite.intro')}
          />
          <form action={propose} className="grid gap-4" noValidate>
            <Field id="invite-email" label={t('members.invite.email')} error={fieldError('email')}>
              <Input
                id="invite-email"
                name="email"
                type="email"
                required
                autoComplete="off"
                aria-invalid={fieldError('email') !== undefined}
                aria-describedby={fieldDescription('invite-email', undefined, fieldError('email'))}
              />
            </Field>
            <Field id="invite-role" label={t('members.invite.role')} error={fieldError('role')}>
              <Select id="invite-role" name="role" defaultValue="staff" required>
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {t(`shell.roles.${role}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {formError !== undefined && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {formError}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setFormOpen(false);
                }}
              >
                {t('shell.actions.cancel')}
              </Button>
              <Button type="submit" disabled={pending} aria-busy={pending}>
                {t('members.invite.submit')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={proposal !== undefined}
        title={t('members.invite.confirm.title')}
        description={t('members.invite.confirm.description')}
        facts={
          proposal === undefined
            ? []
            : [
                {
                  label: t('members.invite.confirm.recipient'),
                  value: proposal.facts.recipient ?? '',
                },
                {
                  label: t('members.invite.confirm.role'),
                  value: t(
                    `shell.roles.${(proposal.facts.role ?? 'staff') as (typeof ROLES)[number]}`,
                  ),
                },
                { label: t('members.invite.confirm.studio'), value: proposal.facts.studio ?? '' },
                {
                  label: t('members.invite.confirm.validDays'),
                  value: t('members.invite.confirm.days', { days: proposal.facts.validDays ?? '' }),
                },
              ]
        }
        confirmLabel={t('members.invite.confirm.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={pending}
        error={approvalError}
        onConfirm={approve}
        onCancel={dismiss}
      />
    </>
  );
}
