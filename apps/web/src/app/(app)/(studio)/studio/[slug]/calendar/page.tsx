import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { dayOf, daysBetween, weekdayOf } from '@studio/core/booking';
import { instantIn, localTimeOf } from '@studio/core/site';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AddAppointment, CancelAppointment } from '@/features/booking/calendar-buttons.tsx';
import { NewDocument } from '@/features/invoicing/new-document.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('booking.calendar.title') };
}

const DAY = 86_400_000;
const plusDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** The Monday of the week a day falls in. */
const mondayOf = (day: string): string => plusDays(day, 1 - weekdayOf(day));

/**
 * The studio's calendar, one week at a time on its own clock (ADR 0047): what
 * is booked, what was entered by hand, what is blocked, and what was cancelled.
 */
export default async function CalendarPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/calendar'>) {
  const { slug } = await params;
  const asked = (await searchParams).week;
  const { actor, membership } = await requireMember(slug);
  const studio = await getKernel().run(commands.studio.get, {}, actor);
  if (studio.status !== 'done') notFound();
  const { timeZone } = studio.output;
  const today = dayOf(new Date(), timeZone);
  const monday = mondayOf(
    typeof asked === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today,
  );
  const days = daysBetween(monday, plusDays(monday, 6));
  const from = instantIn(`${monday}T00:00`, timeZone);
  const to = instantIn(`${plusDays(monday, 7)}T00:00`, timeZone);
  if (from === undefined || to === undefined) notFound();
  const [listed, clients] = await Promise.all([
    getKernel().run(
      commands.appointment.list,
      { from: from.toISOString(), to: to.toISOString() },
      actor,
    ),
    getKernel().run(commands.client.list, {}, actor),
  ]);
  if (listed.status !== 'done' || clients.status !== 'done') notFound();

  const t = await getTranslations();
  const locale = await getLocale();
  const mayEdit = roleCan(membership.role, 'booking:edit');
  const mayInvoice = roleCan(membership.role, 'invoicing:edit');
  const time = (iso: string): string => localTimeOf(new Date(iso), timeZone).slice(11, 16);
  const longDay = (day: string): string =>
    new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${day}T00:00:00Z`));
  const base = `/studio/${slug}/calendar`;
  const link = 'rounded-full border px-4 py-2 text-sm font-medium hover:bg-muted';
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('booking.calendar.heading')}</h1>
        <p className="text-muted-foreground">
          {t('booking.calendar.week', { day: longDay(monday) })}
        </p>
      </div>
      <nav aria-label={t('booking.calendar.heading')} className="flex flex-wrap items-center gap-2">
        <Link href={`${base}?week=${plusDays(monday, -7)}` as Route} className={link}>
          {t('booking.calendar.previous')}
        </Link>
        <Link href={base as Route} className={link}>
          {t('booking.calendar.today')}
        </Link>
        <Link href={`${base}?week=${plusDays(monday, 7)}` as Route} className={link}>
          {t('booking.calendar.next')}
        </Link>
        {mayEdit && (
          <AddAppointment
            slug={slug}
            day={days.includes(today) ? today : monday}
            clients={clients.output.clients}
          />
        )}
        <Link
          href={`${base}/booking` as Route}
          className="ml-auto text-sm text-muted-foreground underline underline-offset-4"
        >
          {t('booking.calendar.setup')}
        </Link>
      </nav>
      <div className="grid gap-4">
        {days.map((day) => {
          const appointments = listed.output.appointments.filter(
            (a) => dayOf(new Date(a.startsAt), timeZone) === day,
          );
          const blocked = listed.output.blocked.filter(
            (b) =>
              dayOf(new Date(b.startsAt), timeZone) <= day &&
              dayOf(new Date(b.endsAt), timeZone) >= day,
          );
          return (
            <Card
              key={day}
              aria-labelledby={`day-${day}`}
              className={day === today ? 'border-foreground' : undefined}
            >
              <CardContent className="grid gap-3 pt-6">
                <h2 id={`day-${day}`} className="text-lg font-semibold">
                  {longDay(day)}
                </h2>
                {appointments.length === 0 && blocked.length === 0 && (
                  <p className="text-sm text-muted-foreground">{t('booking.calendar.free')}</p>
                )}
                <ul className="grid gap-2">
                  {blocked.map((block) => (
                    <li
                      key={block.id}
                      className="rounded-md border border-dashed px-4 py-2 text-sm text-muted-foreground"
                    >
                      {t('booking.calendar.blocked')}
                      {block.note !== null && ` · ${block.note}`}
                    </li>
                  ))}
                  {appointments.map((a) => (
                    <li
                      key={a.id}
                      className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 rounded-md border px-4 py-3"
                    >
                      <span className="font-medium tabular-nums">
                        {time(a.startsAt)}–{time(a.endsAt)}
                      </span>
                      <span
                        className={
                          a.status === 'cancelled'
                            ? 'min-w-0 flex-1 truncate text-muted-foreground line-through'
                            : 'min-w-0 flex-1 truncate'
                        }
                      >
                        {a.title}
                      </span>
                      {a.client !== null && (
                        <Link
                          href={`/studio/${slug}/clients/${a.client.id}` as Route}
                          className="text-sm underline underline-offset-4"
                        >
                          {a.client.name}
                        </Link>
                      )}
                      <span className="text-sm text-muted-foreground">
                        {a.status === 'cancelled'
                          ? t('booking.calendar.cancelled')
                          : a.source === 'booking'
                            ? t('booking.calendar.booked')
                            : ''}
                      </span>
                      {mayInvoice && a.status === 'confirmed' && a.client !== null && (
                        <NewDocument
                          slug={slug}
                          kind="invoice"
                          variant="outline"
                          label={t('invoicing.calendar.invoice')}
                          from={{ appointmentId: a.id }}
                        />
                      )}
                      {mayEdit && a.status === 'confirmed' && (
                        <CancelAppointment
                          slug={slug}
                          appointment={{ id: a.id, title: a.title, booked: a.source === 'booking' }}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
