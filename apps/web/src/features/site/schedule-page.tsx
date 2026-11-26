'use client';

import type { PageLineDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { cancelScheduleAction, proposeScheduleAction } from './schedule-actions.ts';
import { onStudioClock } from './studio-clock.ts';

interface Props {
  slug: string;
  page: PageLineDto;
  /** The studio's time zone: a moment is typed and shown on its clock. */
  timeZone: string;
}

/**
 * Publishing a page's newest version at a later moment (ADR 0042), in the two
 * steps every publication has: the moment is typed, and the confirmation says
 * exactly which version goes live when. A planned publication can be called off.
 */
export function SchedulePage({ slug, page, timeZone }: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const flow = useProposal(slug);
  const [typing, setTyping] = useState(false);
  const [at, setAt] = useState('');
  const [calling, setCalling] = useState(false);
  const [cancelling, startCancelling] = useTransition();
  const facts = flow.proposal?.facts ?? {};
  const id = `schedule-${page.id}`;
  const hint = t('site.pages.schedule.hint', { timeZone });
  const error =
    flow.proposal === undefined && flow.errorCode !== undefined
      ? errorText(t, flow.errorCode)
      : undefined;

  if (page.scheduled !== null) {
    return (
      <>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={t('site.pages.schedule.callOffLabel', { page: page.title })}
          onClick={() => {
            setCalling(true);
          }}
        >
          {t('site.pages.schedule.callOff')}
        </Button>
        <ConfirmDialog
          open={calling}
          title={t('site.pages.schedule.callOffTitle')}
          description={t('site.pages.schedule.callOffDescription', {
            version: page.scheduled.version,
            when: onStudioClock(page.scheduled.at, locale, timeZone),
          })}
          confirmLabel={t('site.pages.schedule.callOffConfirm')}
          cancelLabel={t('shell.actions.cancel')}
          pending={cancelling}
          onConfirm={() => {
            startCancelling(async () => {
              const result = await cancelScheduleAction(slug, page.id);
              setCalling(false);
              if (result.status === 'done') {
                toast.done(t('site.pages.schedule.calledOff', { page: page.title }));
                router.refresh();
              } else toast.failed(errorText(t, result.code));
            });
          }}
          onCancel={() => {
            setCalling(false);
          }}
        />
      </>
    );
  }

  // Only a version that is not live yet can be planned.
  if (page.latestVersion === page.publishedVersion) return null;

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={t('site.pages.schedule.openLabel', { page: page.title })}
        onClick={() => {
          setTyping(true);
        }}
      >
        {t('site.pages.schedule.open')}
      </Button>
      <Dialog
        open={typing && flow.proposal === undefined}
        onOpenChange={(next) => {
          if (!next && !flow.pending) setTyping(false);
        }}
      >
        <DialogContent>
          <DialogHeader
            title={t('site.pages.schedule.title', { page: page.title })}
            description={t('site.pages.schedule.description', { version: page.latestVersion })}
          />
          {page.draft && (
            <p className="text-sm text-muted-foreground">{t('site.pages.schedule.notTheEditor')}</p>
          )}
          <form
            className="grid gap-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              flow.propose(() => proposeScheduleAction(slug, page.id, page.latestVersion, at));
            }}
          >
            <Field id={id} label={t('site.pages.schedule.when')} hint={hint} error={error}>
              <Input
                id={id}
                type="datetime-local"
                step={1}
                value={at}
                onChange={(event) => {
                  setAt(event.target.value);
                }}
                aria-invalid={error !== undefined}
                aria-describedby={fieldDescription(id, hint, error)}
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
                {t('site.pages.schedule.continue')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('site.pages.schedule.confirmTitle')}
        description={t('site.pages.schedule.confirmDescription')}
        facts={[
          { label: t('site.pages.facts.page'), value: facts.page ?? '' },
          { label: t('site.pages.facts.version'), value: facts.version ?? '' },
          {
            label: t('site.pages.schedule.when'),
            value: facts.at === undefined ? '' : onStudioClock(facts.at, locale, timeZone),
          },
        ]}
        confirmLabel={t('site.pages.schedule.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            setTyping(false);
            toast.done(t('site.pages.schedule.planned', { page: page.title }));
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
