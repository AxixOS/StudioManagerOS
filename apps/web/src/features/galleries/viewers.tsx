'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import {
  addGuestAction,
  proposeGallerySendAction,
  removeViewerAction,
  reopenSelectionAction,
} from './actions.ts';

export interface AdminViewer {
  id: string;
  email: string;
  isClient: boolean;
  addedBy: 'studio' | 'client';
  sentAt: string | null;
  submittedAt: string | null;
  submittedCount: number | null;
  /** The file names of the photographs they marked as favourites. */
  favourites: string[];
}

/**
 * Who may look at a gallery (ADR 0054), each with their own picks: the client,
 * the guests the studio added (emailed with the next send) and the guests the
 * client added (never emailed by us). A sent selection can be reopened.
 */
export function GalleryViewers({
  slug,
  galleryId,
  viewers,
  mayEdit,
}: {
  slug: string;
  galleryId: string;
  viewers: AdminViewer[];
  mayEdit: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const emailError = fieldText(t, state.fields?.email);
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(iso),
    );
  const act = (run: () => Promise<FormState>, done: string): void => {
    startTransition(async () => {
      const next = await run();
      if (next.status === 'error') {
        toast.failed(errorText(t, next.code));
        return;
      }
      toast.done(done);
      router.refresh();
    });
  };

  return (
    <div className="grid gap-4">
      {viewers.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('galleries.viewers.none')}</p>
      ) : (
        <ul className="grid gap-2">
          {viewers.map((viewer) => (
            <li key={viewer.id} className="grid gap-2 rounded-lg border p-3 text-sm">
              <p>
                <span className="font-medium">{viewer.email}</span>
                {' · '}
                {viewer.isClient
                  ? t('galleries.viewers.client')
                  : viewer.addedBy === 'client'
                    ? t('galleries.viewers.guestOfClient')
                    : t('galleries.viewers.guest')}
                {' · '}
                {viewer.sentAt === null
                  ? viewer.addedBy === 'studio'
                    ? t('galleries.viewers.notSent')
                    : t('galleries.viewers.signsInThemselves')
                  : t('galleries.viewers.sent', { day: day(viewer.sentAt) })}
              </p>
              <p className="text-muted-foreground">
                {viewer.submittedAt === null
                  ? t('galleries.viewers.favourites', { count: viewer.favourites.length })
                  : t('galleries.viewers.submitted', {
                      count: viewer.submittedCount ?? 0,
                      day: day(viewer.submittedAt),
                    })}
              </p>
              {viewer.favourites.length > 0 && (
                <p className="break-words text-muted-foreground">{viewer.favourites.join(', ')}</p>
              )}
              {mayEdit && (
                <div className="flex flex-wrap gap-2">
                  {viewer.submittedAt !== null && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() => {
                        act(
                          () => reopenSelectionAction(slug, galleryId, viewer.id),
                          t('galleries.viewers.reopened'),
                        );
                      }}
                    >
                      {t('galleries.viewers.reopen')}
                    </Button>
                  )}
                  {!viewer.isClient && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      aria-label={t('galleries.viewers.removeNamed', { email: viewer.email })}
                      onClick={() => {
                        act(
                          () => removeViewerAction(slug, galleryId, viewer.id),
                          t('galleries.viewers.removed'),
                        );
                      }}
                    >
                      {t('galleries.viewers.remove')}
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {mayEdit && (
        <form
          className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_auto] sm:items-end"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const target = event.currentTarget;
            startTransition(async () => {
              const next = await addGuestAction(slug, galleryId, form);
              setState(next);
              if (next.status !== 'done') return;
              target.reset();
              toast.done(t('galleries.viewers.added'));
              router.refresh();
            });
          }}
        >
          <Field
            id="gallery-guest"
            label={t('galleries.viewers.guestEmail')}
            hint={t('galleries.viewers.guestHint')}
            error={emailError}
          >
            <Input
              id="gallery-guest"
              name="email"
              type="email"
              autoComplete="off"
              aria-invalid={emailError !== undefined}
              aria-describedby={fieldDescription(
                'gallery-guest',
                t('galleries.viewers.guestHint'),
                emailError,
              )}
            />
          </Field>
          <Button type="submit" variant="outline" disabled={pending}>
            {t('galleries.viewers.add')}
          </Button>
        </form>
      )}
    </div>
  );
}

/** Emails the gallery (ADR 0054): a proposal, so the person sees to whom and until when first. */
export function SendGallery({ slug, galleryId }: { slug: string; galleryId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const flow = useProposal(slug);
  const lastDay = flow.proposal?.facts.lastDay;
  return (
    <>
      <Button
        type="button"
        disabled={flow.pending}
        onClick={() => {
          flow.propose(() =>
            proposeGallerySendAction(slug, galleryId, locale === 'de' ? 'de' : 'en'),
          );
        }}
      >
        {t('galleries.send.open')}
      </Button>
      {flow.proposal === undefined && flow.errorCode !== undefined && (
        <p role="alert" className="w-full text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('galleries.send.title')}
        description={t('galleries.send.text')}
        facts={[
          { label: t('galleries.send.gallery'), value: flow.proposal?.facts.gallery ?? '' },
          { label: t('galleries.send.photos'), value: flow.proposal?.facts.photos ?? '' },
          { label: t('galleries.send.to'), value: flow.proposal?.facts.to ?? '' },
          {
            label: t('galleries.send.until'),
            value:
              lastDay === undefined
                ? ''
                : new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
                    new Date(`${lastDay}T00:00:00Z`),
                  ),
          },
        ]}
        confirmLabel={t('galleries.send.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('galleries.send.done'));
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </>
  );
}
