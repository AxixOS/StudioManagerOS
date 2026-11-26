'use client';

import type { PageLineDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeMoveAction } from './page-admin-actions.ts';

/**
 * Gives a page another address, in two steps a person can see: the new address
 * is typed, and the confirmation says exactly what happens to the old one. If
 * the page was ever public, its old address leads to the new one from then on.
 */
export function MovePage({ slug, page }: { slug: string; page: PageLineDto }) {
  const t = useTranslations();
  const flow = useProposal(slug);
  const [typing, setTyping] = useState(false);
  const [address, setAddress] = useState(page.path);
  const facts = flow.proposal?.facts ?? {};
  const hint = t('site.pages.move.hint');
  const error =
    flow.proposal === undefined && flow.errorCode !== undefined
      ? errorText(t, flow.errorCode)
      : undefined;

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={t('site.pages.move.openLabel', { page: page.title })}
        onClick={() => {
          setAddress(page.path);
          setTyping(true);
        }}
      >
        {t('site.pages.move.open')}
      </Button>
      <Dialog
        open={typing && flow.proposal === undefined}
        onOpenChange={(next) => {
          if (!next && !flow.pending) setTyping(false);
        }}
      >
        <DialogContent>
          <DialogHeader
            title={t('site.pages.move.title', { page: page.title })}
            description={t('site.pages.move.description')}
          />
          <form
            className="grid gap-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              flow.propose(() => proposeMoveAction(slug, page.id, address));
            }}
          >
            <Field id={`move-${page.id}`} label={t('site.pages.move.to')} hint={hint} error={error}>
              <Input
                id={`move-${page.id}`}
                value={address}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setAddress(event.target.value);
                }}
                aria-invalid={error !== undefined}
                aria-describedby={fieldDescription(`move-${page.id}`, hint, error)}
              />
            </Field>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={flow.pending}
                onClick={() => {
                  setTyping(false);
                }}
              >
                {t('shell.actions.cancel')}
              </Button>
              <Button type="submit" disabled={flow.pending}>
                {t('site.pages.move.continue')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('site.pages.move.confirm.title')}
        description={
          facts.redirect === 'yes'
            ? t('site.pages.move.confirm.leaves')
            : t('site.pages.move.confirm.leavesNothing')
        }
        facts={[
          { label: t('site.pages.facts.page'), value: facts.page ?? '' },
          { label: t('site.pages.move.confirm.from'), value: facts.from ?? '' },
          { label: t('site.pages.move.confirm.to'), value: facts.to ?? '' },
          ...((facts.followers ?? '0') === '0'
            ? []
            : [
                {
                  label: t('site.pages.move.confirm.followers'),
                  value: t('site.pages.move.confirm.followersValue', {
                    count: Number(facts.followers),
                  }),
                },
              ]),
        ]}
        confirmLabel={t('site.pages.move.confirm.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            setTyping(false);
            toast.done(t('site.pages.move.moved', { page: page.title }));
          });
        }}
        onCancel={() => {
          flow.dismiss(() => {
            setTyping(false);
            toast.done(t('site.unchanged'));
          });
        }}
      />
    </>
  );
}
