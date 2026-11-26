'use server';

import { commands } from '@studio/core';
import { parseAmount } from '@studio/core/money';
import { instantIn } from '@studio/core/site';
import { revalidatePath } from 'next/cache';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

type Actor = Awaited<ReturnType<typeof requireMember>>['actor'];

const refresh = (slug: string): void => {
  revalidatePath(`/studio/${slug}/calendar`, 'layout');
};

/** The studio's time zone: a day and a time typed in the admin are on its clock. */
async function timeZoneOf(actor: Actor): Promise<string> {
  const studio = await getKernel().run(commands.studio.get, {}, actor);
  if (studio.status !== 'done') throw new Error('Reading the studio must not need approval.');
  return studio.output.timeZone;
}

/** A day and a time typed on the studio's clock, as the moment it means; '' for what is no moment. */
const momentOf = (local: string, timeZone: string): string =>
  instantIn(local, timeZone)?.toISOString() ?? '';

const whole = (form: FormData, name: string): number => {
  const value = Number(text(form, name).trim());
  // Something that is no whole number is handed on as such, and the command refuses it.
  return Number.isInteger(value) ? value : Number.NaN;
};

/** Puts an appointment in the calendar by hand. */
export async function addAppointmentAction(slug: string, form: FormData): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const timeZone = await timeZoneOf(actor);
  const day = text(form, 'day');
  const clientId = text(form, 'clientId');
  try {
    await getKernel().run(
      commands.appointment.add,
      {
        title: text(form, 'title'),
        startsAt: momentOf(`${day}T${text(form, 'from')}`, timeZone),
        endsAt: momentOf(`${day}T${text(form, 'until')}`, timeZone),
        location: text(form, 'location'),
        notes: text(form, 'notes'),
        clientId: clientId === '' ? null : clientId,
      },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

export async function cancelAppointmentAction(
  slug: string,
  appointmentId: string,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.appointment.cancel, { appointmentId }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Adds a booking type, or changes one. A price is typed as people write money. */
export async function saveBookingTypeAction(
  slug: string,
  bookingTypeId: string | null,
  currency: string,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const typed = text(form, 'price').trim();
  let price: { amountMinor: number; currency: string } | null = null;
  if (typed !== '') {
    const amountMinor = parseAmount(typed, currency);
    if (amountMinor === undefined) {
      return { status: 'error', code: 'invalid_input', fields: { price: 'price_unreadable' } };
    }
    price = { amountMinor, currency };
  }
  const cap = text(form, 'dailyCap').trim();
  const type = {
    name: text(form, 'name'),
    description: text(form, 'description'),
    durationMinutes: whole(form, 'durationMinutes'),
    bufferBeforeMinutes: whole(form, 'bufferBeforeMinutes'),
    bufferAfterMinutes: whole(form, 'bufferAfterMinutes'),
    noticeMinutes: whole(form, 'noticeHours') * 60,
    horizonDays: whole(form, 'horizonDays'),
    dailyCap: cap === '' ? null : whole(form, 'dailyCap'),
    stepMinutes: whole(form, 'stepMinutes'),
    location: text(form, 'location'),
    price,
    cancelUntilHours: whole(form, 'cancelUntilHours'),
    bookable: form.get('bookable') === 'on',
  };
  try {
    if (bookingTypeId === null) await getKernel().run(commands.bookingType.add, type, actor);
    else await getKernel().run(commands.bookingType.update, { ...type, bookingTypeId }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

export async function removeBookingTypeAction(
  slug: string,
  bookingTypeId: string,
  removed: boolean,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.bookingType.remove, { bookingTypeId, removed }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Replaces the weekly hours with the windows typed: one per open weekday. */
export async function saveHoursAction(
  slug: string,
  hours: { weekday: number; startMinute: number; endMinute: number }[],
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.booking.setHours, { hours }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Blocks a stretch typed on the studio's clock. */
export async function blockTimeAction(slug: string, form: FormData): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const timeZone = await timeZoneOf(actor);
  try {
    await getKernel().run(
      commands.blockedTime.add,
      {
        startsAt: momentOf(text(form, 'from'), timeZone),
        endsAt: momentOf(text(form, 'until'), timeZone),
        note: text(form, 'note'),
      },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

export async function unblockTimeAction(slug: string, blockedTimeId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.blockedTime.remove, { blockedTimeId }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}
