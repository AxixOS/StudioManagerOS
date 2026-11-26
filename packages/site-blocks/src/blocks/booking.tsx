import type { BlockOf } from '@studio/core/site';
import { formatMoney } from '@studio/core/money';
import type { ReactNode } from 'react';
import { Section, SectionHeading } from '../parts/section.tsx';
import type { BlockContext, BookingContext } from './context.ts';
import { FORM_FIELDS } from './form.tsx';

interface Props {
  block: BlockOf<'booking'>;
  context: BlockContext;
}

/** The names a booking's own fields are posted under, besides those of every form. */
export const BOOKING_FIELDS = { type: 'booking-type', start: 'booking-start' } as const;

const chip =
  'inline-flex min-h-11 items-center rounded-site border border-line px-4 py-2 text-base text-ink no-underline hover:border-brand aria-[current=true]:border-brand aria-[current=true]:bg-brand aria-[current=true]:text-on-brand editorial:rounded-none';
const input =
  'mt-2 block w-full rounded-site border border-line bg-ground px-4 py-3 text-base text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand editorial:rounded-none';
const label = 'block text-base font-medium text-heading';

const dayLabel = (day: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

/**
 * Booking a time (ADR 0047), with no script: choose what to book, then a day,
 * then a time, each step an address the server draws afresh with the free
 * times as they are now, and one plain form at the end. The server checks the
 * time again when the form arrives.
 *
 * Drawn without a booking context (the editor's preview), it shows what a
 * visitor will see first and books nothing.
 */
export function Booking({ block, context }: Props): ReactNode {
  const { t, locale } = context;
  const booking: BookingContext | undefined = context.booking;
  const here = (query: string): string => `${booking?.action ?? ''}?${query}#${block.id}`;

  if (booking?.booked?.block === block.id) {
    return (
      <Section id={block.id} type="booking">
        <SectionHeading heading={block.heading} />
        <p
          role="status"
          className="mx-auto max-w-2xl rounded-site bg-card p-6 text-lg text-ink editorial:mx-0"
        >
          {block.thanks}
        </p>
      </Section>
    );
  }

  const types = booking?.availability.types ?? [];
  const chosen = types.find((type) => type.key === booking?.availability.chosen);
  const refused = booking?.refused?.block === block.id ? booking.refused : undefined;

  return (
    <Section id={block.id} type="booking">
      <SectionHeading heading={block.heading} intro={block.intro} />
      <div className="mx-auto grid max-w-3xl gap-8 editorial:mx-0">
        {booking === undefined || types.length === 0 ? (
          <p className="text-lg text-muted">{t('booking.nothing')}</p>
        ) : (
          <nav aria-label={t('booking.what')} className="grid gap-3">
            <h3 className="text-xl font-semibold">{t('booking.what')}</h3>
            <ul className="grid gap-3 sm:grid-cols-2">
              {types.map((type) => (
                <li key={type.key}>
                  <a
                    href={here(`type=${type.key}`)}
                    aria-current={type.key === chosen?.key ? 'true' : undefined}
                    className="flex h-full flex-col rounded-site border border-line bg-card p-5 no-underline hover:border-brand aria-[current=true]:border-brand editorial:rounded-none"
                  >
                    <span className="text-lg font-semibold text-heading">{type.name}</span>
                    <span className="mt-1 text-base text-muted">
                      {t('booking.minutes', { minutes: type.durationMinutes })}
                      {type.price !== null &&
                        ` · ${formatMoney(type.price.amountMinor, type.price.currency, locale)}`}
                      {type.location !== null && ` · ${type.location}`}
                    </span>
                    {type.description !== null && (
                      <span className="mt-2 text-base text-ink">{type.description}</span>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {booking !== undefined && chosen !== undefined && (
          <nav aria-label={t('booking.when')} className="grid gap-3">
            <h3 className="text-xl font-semibold">{t('booking.when')}</h3>
            {booking.availability.days.length === 0 ? (
              <p className="text-base text-muted">{t('booking.noDays')}</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {booking.availability.days.map(({ day }) => (
                  <li key={day}>
                    <a
                      href={here(`type=${chosen.key}&day=${day}`)}
                      aria-current={day === booking.day ? 'true' : undefined}
                      className={chip}
                    >
                      {dayLabel(day, locale)}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </nav>
        )}

        {booking !== undefined && chosen !== undefined && booking.day !== undefined && (
          <form
            method="post"
            action={`${booking.action}?type=${chosen.key}&day=${booking.day}#${block.id}`}
            className="grid gap-6"
          >
            {refused !== undefined && (
              <p
                role="alert"
                className="rounded-site border border-line bg-card p-4 text-base text-ink"
              >
                {refused.taken ? t('booking.taken') : t('form.problems.heading')}
              </p>
            )}
            <input type="hidden" name={FORM_FIELDS.block} value={block.id} />
            <input type="hidden" name={FORM_FIELDS.stamp} value={booking.stamp} />
            <input type="hidden" name={BOOKING_FIELDS.type} value={chosen.key} />
            {Object.entries(booking.campaign).map(([tag, value]) => (
              <input key={tag} type="hidden" name={`utm_${tag}`} value={value} />
            ))}
            <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
              <label htmlFor={`${block.id}-website`}>{t('form.hidden')}</label>
              <input
                id={`${block.id}-website`}
                type="text"
                name={FORM_FIELDS.hidden}
                tabIndex={-1}
                autoComplete="off"
                defaultValue=""
              />
            </div>
            <fieldset className="grid gap-3">
              <legend className="mb-3 text-xl font-semibold">{t('booking.time')}</legend>
              {booking.availability.times.length === 0 ? (
                <p className="text-base text-muted">{t('booking.noTimes')}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {booking.availability.times.map((time) => (
                    <label
                      key={time.start}
                      className={`${chip} cursor-pointer has-checked:border-brand has-checked:bg-brand has-checked:text-on-brand has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand`}
                    >
                      <input
                        type="radio"
                        name={BOOKING_FIELDS.start}
                        value={time.start}
                        required
                        defaultChecked={refused?.values.start === time.start}
                        className="sr-only"
                      />
                      {time.local}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            {(['name', 'email', 'phone', 'message'] as const).map((field) => {
              const id = `${block.id}-${field}`;
              const code = refused?.problems[field];
              const problem =
                code === undefined
                  ? undefined
                  : t(
                      code === 'email_invalid'
                        ? 'form.problems.email_invalid'
                        : code === 'name_missing'
                          ? 'form.problems.name_missing'
                          : 'form.problems.heading',
                    );
              const required = field === 'name' || field === 'email';
              const shared = {
                id,
                name: FORM_FIELDS[field],
                defaultValue: refused?.values[field] ?? '',
                className: input,
                required,
                'aria-invalid': problem === undefined ? undefined : true,
                'aria-describedby': problem === undefined ? undefined : `${id}-problem`,
              };
              return (
                <div key={field}>
                  <label htmlFor={id} className={label}>
                    {t(
                      field === 'name'
                        ? 'form.name'
                        : field === 'email'
                          ? 'form.email'
                          : field === 'phone'
                            ? 'form.phone'
                            : 'form.note',
                    )}
                    {!required && (
                      <span className="font-normal text-muted"> {t('form.optional')}</span>
                    )}
                  </label>
                  {field === 'message' ? (
                    <textarea rows={4} maxLength={5000} {...shared} />
                  ) : (
                    <input
                      type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'}
                      autoComplete={
                        field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'name'
                      }
                      maxLength={field === 'email' ? 254 : field === 'phone' ? 40 : 200}
                      {...shared}
                    />
                  )}
                  {problem !== undefined && (
                    <p id={`${id}-problem`} className="mt-2 text-base font-medium text-ink">
                      {problem}
                    </p>
                  )}
                </div>
              );
            })}
            {booking.termsPath !== undefined && (
              <p className="text-base text-muted">
                {t('booking.terms')}{' '}
                <a href={booking.termsPath} className="underline">
                  {t('booking.termsLink')}
                </a>
                .
              </p>
            )}
            <div>
              <button
                type="submit"
                className="inline-flex min-h-12 items-center justify-center rounded-site bg-brand px-6 py-3 text-base font-semibold text-on-brand hover:bg-brand-strong editorial:rounded-none"
              >
                {t('booking.book')}
              </button>
            </div>
          </form>
        )}
      </div>
    </Section>
  );
}
