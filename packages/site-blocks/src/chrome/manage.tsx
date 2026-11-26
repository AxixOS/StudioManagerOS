import type { ReactNode } from 'react';
import { CONTAINER } from '../parts/section.tsx';
import type { SiteLocale, SiteTranslate } from '../translator.ts';

/** A booking as its client's link shows it (ADR 0047). */
export interface ManagedBooking {
  name: string;
  /** Day and time on the studio's clock: `2026-11-24T09:00`. */
  local: string;
  location: string | null;
  status: 'confirmed' | 'cancelled';
  mayChange: boolean;
  changeableUntil: string;
  days: readonly { day: string }[];
  times: readonly { start: string; local: string }[];
}

export interface ManageProps {
  booking: ManagedBooking | undefined;
  /** The link's own address: every form and link of this page leads back to it. */
  action: string;
  /** The day chosen to move to, if any. */
  day?: string;
  /** The client pressed "Cancel": the page asks once more before it does. */
  asking?: boolean;
  /** What just happened, to say so at the top. */
  done?: 'cancelled' | 'moved' | 'taken' | 'too-late';
  locale: SiteLocale;
  t: SiteTranslate;
}

const when = (local: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${local}:00Z`));

const chip =
  'inline-flex min-h-11 items-center rounded-site border border-line px-4 py-2 text-base text-ink no-underline hover:border-brand aria-[current=true]:border-brand aria-[current=true]:bg-brand aria-[current=true]:text-on-brand editorial:rounded-none';
const button =
  'inline-flex min-h-12 items-center justify-center rounded-site bg-brand px-6 py-3 text-base font-semibold text-on-brand hover:bg-brand-strong editorial:rounded-none';

/**
 * What a client sees by the link in their confirmation: the booking, and until
 * the booking type's limit, a way to cancel it or move it to another free time.
 * Plain links and forms, no script, in the studio's own frame.
 */
export function ManageBooking({
  booking,
  action,
  day,
  asking,
  done,
  locale,
  t,
}: ManageProps): ReactNode {
  const message =
    done === 'cancelled'
      ? t('manage.cancelledNow')
      : done === 'moved'
        ? t('manage.movedNow')
        : done === 'taken'
          ? t('booking.taken')
          : done === 'too-late'
            ? t('manage.tooLate')
            : undefined;
  return (
    <div className={`${CONTAINER} grid max-w-3xl gap-8 py-12 sm:py-16`}>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{t('manage.heading')}</h1>
      {message !== undefined && (
        <p role="status" className="rounded-site bg-card p-5 text-lg text-ink">
          {message}
        </p>
      )}
      {booking === undefined ? (
        <p className="text-lg text-ink">{t('manage.notFound')}</p>
      ) : (
        <>
          <dl className="grid gap-2 rounded-site border border-line p-6 text-lg editorial:rounded-none">
            <dt className="sr-only">{t('manage.what')}</dt>
            <dd className="text-xl font-semibold text-heading">{booking.name}</dd>
            <dt className="sr-only">{t('manage.when')}</dt>
            <dd className={booking.status === 'cancelled' ? 'text-muted line-through' : 'text-ink'}>
              {when(booking.local, locale)}
            </dd>
            {booking.location !== null && (
              <>
                <dt className="sr-only">{t('manage.where')}</dt>
                <dd className="text-ink">{booking.location}</dd>
              </>
            )}
            {booking.status === 'cancelled' && (
              <dd className="font-semibold text-ink">{t('manage.isCancelled')}</dd>
            )}
          </dl>
          {booking.status === 'confirmed' && !booking.mayChange && (
            <p className="text-lg text-ink">{t('manage.tooLate')}</p>
          )}
          {booking.mayChange && (
            <>
              <p className="text-base text-muted">
                {t('manage.until', { until: when(booking.changeableUntil, locale) })}
              </p>
              <section aria-labelledby="move-heading" className="grid gap-3">
                <h2 id="move-heading" className="text-2xl font-semibold">
                  {t('manage.move')}
                </h2>
                <ul className="flex flex-wrap gap-2">
                  {booking.days.map((each) => (
                    <li key={each.day}>
                      <a
                        href={`${action}?day=${each.day}`}
                        aria-current={each.day === day ? 'true' : undefined}
                        className={chip}
                      >
                        {new Intl.DateTimeFormat(locale, {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                          timeZone: 'UTC',
                        }).format(new Date(`${each.day}T00:00:00Z`))}
                      </a>
                    </li>
                  ))}
                </ul>
                {day !== undefined && (
                  <form method="post" action={`${action}?day=${day}`} className="grid gap-4">
                    <input type="hidden" name="manage" value="move" />
                    <fieldset className="flex flex-wrap gap-2">
                      <legend className="mb-2 text-lg font-medium">{t('booking.time')}</legend>
                      {booking.times.map((time) => (
                        <label
                          key={time.start}
                          className={`${chip} cursor-pointer has-checked:border-brand has-checked:bg-brand has-checked:text-on-brand has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand`}
                        >
                          <input
                            type="radio"
                            name="start"
                            value={time.start}
                            required
                            className="sr-only"
                          />
                          {time.local}
                        </label>
                      ))}
                    </fieldset>
                    <div>
                      <button type="submit" className={button}>
                        {t('manage.moveButton')}
                      </button>
                    </div>
                  </form>
                )}
              </section>
              {/* Cancelling asks once more: a link first, then the form that does it. */}
              {asking === true ? (
                <form
                  method="post"
                  action={action}
                  className="grid gap-3 rounded-site border border-line p-5 editorial:rounded-none"
                >
                  <p className="text-lg text-ink">{t('manage.ask')}</p>
                  <input type="hidden" name="manage" value="cancel" />
                  <div className="flex flex-wrap gap-3">
                    <button type="submit" className={button}>
                      {t('manage.confirmCancel')}
                    </button>
                    <a
                      href={action}
                      className="inline-flex min-h-12 items-center rounded-site border border-line px-6 py-3 text-base font-semibold text-ink hover:border-brand editorial:rounded-none"
                    >
                      {t('manage.keep')}
                    </a>
                  </div>
                </form>
              ) : (
                <a
                  href={`${action}?cancel=ask`}
                  className="inline-flex min-h-12 justify-self-start items-center rounded-site border border-line px-6 py-3 text-base font-semibold text-ink hover:border-brand editorial:rounded-none"
                >
                  {t('manage.cancel')}
                </a>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
