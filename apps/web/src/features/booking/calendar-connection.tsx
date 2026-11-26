'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { connectCalendarAction, disconnectCalendarAction } from './calendar-actions.ts';

type Failure =
  'google_unreachable' | 'google_refused' | 'google_answer_unreadable' | 'token_unreadable';

export interface ConnectionView {
  status: 'connecting' | 'connected' | 'failing';
  /** When it was last read, on the studio's clock; `null` if never. */
  lastRead: string | null;
  busy: number;
  failure: Failure | null;
  /** Read, but more than an hour ago: the booking page offers nothing. */
  stale: boolean;
}

/** The studio's Google calendar: whether it is connected, how it went, and the buttons (ADR 0048). */
export function CalendarConnection({
  slug,
  available,
  mayConnect,
  connection,
  returned,
}: {
  slug: string;
  available: boolean;
  mayConnect: boolean;
  connection: ConnectionView | null;
  returned: 'connecting' | 'refused' | 'failed' | null;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const state =
    connection === null
      ? null
      : connection.status === 'connecting'
        ? t('booking.google.connecting')
        : connection.status === 'failing' && connection.failure !== null
          ? t('booking.google.failing', {
              reason: t(`booking.google.reasons.${connection.failure}`),
            })
          : connection.stale
            ? t('booking.google.stale')
            : t('booking.google.connected', {
                when: connection.lastRead ?? '',
                busy: connection.busy,
              });

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{t('booking.google.intro')}</p>
      {returned !== null && connection?.status !== 'connected' && (
        <p role="status" className="text-sm font-medium">
          {t(`booking.google.returned.${returned}`)}
        </p>
      )}
      {state !== null && <p className="text-sm">{state}</p>}
      {!available ? (
        <p className="text-sm text-muted-foreground">{t('booking.google.unavailable')}</p>
      ) : !mayConnect ? (
        connection === null && (
          <p className="text-sm text-muted-foreground">{t('booking.google.ownerOnly')}</p>
        )
      ) : (
        <div className="flex flex-wrap gap-2">
          {(connection === null || connection.status === 'failing') && (
            <form action={connectCalendarAction.bind(null, slug)}>
              <Button type="submit">
                {connection === null ? t('booking.google.connect') : t('booking.google.reconnect')}
              </Button>
            </form>
          )}
          {connection !== null && (
            <Button
              variant="outline"
              onClick={() => {
                setAsking(true);
              }}
            >
              {t('booking.google.disconnect')}
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={asking}
        title={t('booking.google.confirmTitle')}
        description={t('booking.google.confirmText')}
        confirmLabel={t('booking.google.confirm')}
        cancelLabel={t('booking.google.keep')}
        pending={pending}
        error={error}
        onConfirm={() => {
          startTransition(async () => {
            const result = await disconnectCalendarAction(slug);
            if (result.status === 'error') {
              setError(errorText(t, result.code));
              return;
            }
            setAsking(false);
            toast.done(t('booking.google.disconnected'));
            router.replace(`/studio/${slug}/calendar/booking`);
            router.refresh();
          });
        }}
        onCancel={() => {
          setAsking(false);
          setError(undefined);
        }}
      />
    </div>
  );
}
