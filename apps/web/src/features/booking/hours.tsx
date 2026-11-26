'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { blockTimeAction, saveHoursAction, unblockTimeAction } from './actions.ts';

const WEEKDAYS = [
  [1, 'booking.setup.weekdays.mon'],
  [2, 'booking.setup.weekdays.tue'],
  [3, 'booking.setup.weekdays.wed'],
  [4, 'booking.setup.weekdays.thu'],
  [5, 'booking.setup.weekdays.fri'],
  [6, 'booking.setup.weekdays.sat'],
  [7, 'booking.setup.weekdays.sun'],
] as const;

const asTime = (minute: number): string =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const asMinute = (time: string): number => {
  const [hours = '0', minutes = '0'] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
};

interface Day {
  open: boolean;
  from: string;
  until: string;
}

/** The weekly hours, one window per day: open or closed, from and until, on the studio's clock. */
export function WeeklyHours({
  slug,
  hours,
  mayEdit,
}: {
  slug: string;
  hours: readonly { weekday: number; startMinute: number; endMinute: number }[];
  mayEdit: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [days, setDays] = useState<Record<number, Day>>(() =>
    Object.fromEntries(
      WEEKDAYS.map(([weekday]) => {
        const window = hours.find((each) => each.weekday === weekday);
        return [
          weekday,
          window === undefined
            ? { open: false, from: '09:00', until: '17:00' }
            : { open: true, from: asTime(window.startMinute), until: asTime(window.endMinute) },
        ];
      }),
    ),
  );
  const change = (weekday: number, part: Partial<Day>): void => {
    setDays((current) => ({ ...current, [weekday]: { ...(current[weekday] as Day), ...part } }));
  };
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const windows = WEEKDAYS.flatMap(([weekday]) => {
          const day = days[weekday];
          return day?.open === true
            ? [
                {
                  weekday,
                  startMinute: asMinute(day.from),
                  endMinute: asMinute(day.until === '00:00' ? '24:00' : day.until),
                },
              ]
            : [];
        });
        startTransition(async () => {
          const result = await saveHoursAction(slug, windows);
          if (result.status === 'error') {
            toast.failed(errorText(t, result.code));
            return;
          }
          toast.done(t('booking.setup.hoursSaved'));
          router.refresh();
        });
      }}
    >
      {WEEKDAYS.map(([weekday, label]) => {
        const day = days[weekday] as Day;
        return (
          <fieldset
            key={weekday}
            disabled={!mayEdit}
            className="flex min-w-0 flex-wrap items-center gap-3 rounded-md border px-4 py-2"
          >
            <legend className="sr-only">{t(label)}</legend>
            <label className="flex w-36 items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={day.open}
                className="size-4"
                onChange={(event) => {
                  change(weekday, { open: event.target.checked });
                }}
              />
              {t(label)}
            </label>
            {day.open ? (
              <>
                <label className="sr-only" htmlFor={`from-${String(weekday)}`}>
                  {`${t(label)}: ${t('booking.setup.blockFrom')}`}
                </label>
                <Input
                  id={`from-${String(weekday)}`}
                  type="time"
                  value={day.from}
                  className="w-32"
                  onChange={(event) => {
                    change(weekday, { from: event.target.value });
                  }}
                />
                <span aria-hidden="true">–</span>
                <label className="sr-only" htmlFor={`until-${String(weekday)}`}>
                  {`${t(label)}: ${t('booking.setup.blockUntil')}`}
                </label>
                <Input
                  id={`until-${String(weekday)}`}
                  type="time"
                  value={day.until}
                  className="w-32"
                  onChange={(event) => {
                    change(weekday, { until: event.target.value });
                  }}
                />
              </>
            ) : (
              <span className="text-sm text-muted-foreground">{t('booking.setup.closed')}</span>
            )}
          </fieldset>
        );
      })}
      {mayEdit && (
        <div>
          <Button type="submit" disabled={pending}>
            {t('booking.setup.saveHours')}
          </Button>
        </div>
      )}
    </form>
  );
}

/** Times blocked from bookings: added with a from and an until, freed again with one press. */
export function BlockedTimes({
  slug,
  blocked,
  mayEdit,
}: {
  slug: string;
  blocked: readonly { id: string; label: string; note: string | null }[];
  mayEdit: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const untilError = fieldText(t, problems.endsAt) ?? fieldText(t, problems.startsAt);
  return (
    <div className="grid gap-4">
      {mayEdit && (
        <form
          className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const element = event.currentTarget;
            startTransition(async () => {
              const result = await blockTimeAction(slug, form);
              if (result.status === 'error') {
                setProblems(result.fields ?? {});
                if (Object.keys(result.fields ?? {}).length === 0)
                  toast.failed(errorText(t, result.code));
                return;
              }
              setProblems({});
              element.reset();
              toast.done(t('booking.setup.blockedDone'));
              router.refresh();
            });
          }}
        >
          <Field id="block-from" label={t('booking.setup.blockFrom')}>
            <Input id="block-from" name="from" type="datetime-local" required />
          </Field>
          <Field id="block-until" label={t('booking.setup.blockUntil')} error={untilError}>
            <Input
              id="block-until"
              name="until"
              type="datetime-local"
              required
              aria-describedby={fieldDescription('block-until', undefined, untilError)}
            />
          </Field>
          <Field id="block-note" label={t('booking.setup.blockNote')}>
            <Input id="block-note" name="note" maxLength={200} autoComplete="off" />
          </Field>
          <Button type="submit" disabled={pending}>
            {t('booking.setup.block')}
          </Button>
        </form>
      )}
      {blocked.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('booking.setup.noBlocked')}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {blocked.map((block) => (
            <li key={block.id} className="flex min-w-0 flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{block.label}</span>
                {block.note !== null && (
                  <span className="block text-sm text-muted-foreground">{block.note}</span>
                )}
              </span>
              {mayEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  aria-label={t('booking.setup.unblock', { when: block.label })}
                  onClick={() => {
                    startTransition(async () => {
                      const result = await unblockTimeAction(slug, block.id);
                      if (result.status === 'error') {
                        toast.failed(errorText(t, result.code));
                        return;
                      }
                      toast.done(t('booking.setup.unblocked'));
                      router.refresh();
                    });
                  }}
                >
                  {t('booking.setup.free')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
