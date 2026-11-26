import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BookingTypes } from '@/features/booking/booking-types.tsx';
import { CalendarConnection } from '@/features/booking/calendar-connection.tsx';
import { calendarAvailable } from '@/features/booking/google.ts';
import { BlockedTimes, WeeklyHours } from '@/features/booking/hours.tsx';
import { onStudioClock } from '@/features/site/studio-clock.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('booking.setup.title') };
}

/** How Google sent the owner back, as the address says it. */
const RETURNED = ['connecting', 'refused', 'failed'] as const;
const FAILURES = [
  'google_unreachable',
  'google_refused',
  'google_answer_unreadable',
  'token_unreadable',
] as const;

/**
 * What visitors can book, and when (ADR 0047): booking types, weekly hours,
 * blocked times, and the studio's Google calendar (ADR 0048).
 */
export default async function BookingSetupPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/calendar/booking'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const [types, hours, studio, calendar] = await Promise.all([
    getKernel().run(commands.bookingType.list, {}, actor),
    getKernel().run(commands.booking.hours, {}, actor),
    getKernel().run(commands.studio.get, {}, actor),
    getKernel().run(commands.calendar.status, {}, actor),
  ]);
  if (
    types.status !== 'done' ||
    hours.status !== 'done' ||
    studio.status !== 'done' ||
    calendar.status !== 'done'
  ) {
    notFound();
  }
  const t = await getTranslations();
  const locale = await getLocale();
  const { timeZone, currency } = studio.output;
  const mayEdit = roleCan(membership.role, 'booking:edit');
  const asked = (await searchParams).calendar;
  const returned = RETURNED.find((each) => each === asked) ?? null;
  const connection = calendar.output.connection;
  return (
    <div className="grid gap-6">
      <Link
        href={`/studio/${slug}/calendar` as Route}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t('booking.setup.back')}
      </Link>
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('booking.setup.heading')}</h1>
        <p className="text-muted-foreground">{t('booking.setup.intro')}</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{t('booking.setup.types')}</CardTitle>
        </CardHeader>
        <CardContent>
          <BookingTypes
            slug={slug}
            currency={currency}
            types={types.output.types}
            mayEdit={mayEdit}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('booking.setup.hours')}</CardTitle>
          <CardDescription>{t('booking.setup.hoursIntro')}</CardDescription>
        </CardHeader>
        <CardContent>
          <WeeklyHours slug={slug} hours={hours.output.hours} mayEdit={mayEdit} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('booking.setup.blocked')}</CardTitle>
          <CardDescription>{t('booking.setup.blockedIntro')}</CardDescription>
        </CardHeader>
        <CardContent>
          <BlockedTimes
            slug={slug}
            mayEdit={mayEdit}
            blocked={hours.output.blocked.map((block) => ({
              id: block.id,
              label: `${onStudioClock(block.startsAt, locale, timeZone)} – ${onStudioClock(block.endsAt, locale, timeZone)}`,
              note: block.note,
            }))}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('booking.google.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <CalendarConnection
            slug={slug}
            available={calendarAvailable()}
            mayConnect={roleCan(membership.role, 'calendar:connect')}
            returned={returned}
            connection={
              connection === null
                ? null
                : {
                    status: connection.status,
                    lastRead:
                      connection.lastReadAt === null
                        ? null
                        : onStudioClock(connection.lastReadAt, locale, timeZone),
                    busy: connection.busy,
                    failure: FAILURES.find((each) => each === connection.failure) ?? null,
                    stale: !connection.fresh,
                  }
            }
          />
        </CardContent>
      </Card>
    </div>
  );
}
