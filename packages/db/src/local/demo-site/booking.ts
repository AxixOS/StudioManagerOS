/**
 * What the demo studios offer to be booked, and when (ADR 0047). Invented,
 * like everything of the demo studios.
 */
import type { BookingTypeFields } from '../../queries/booking.ts';

interface DemoBooking {
  types: Omit<BookingTypeFields, 'bookable'>[];
  hours: { weekday: number; startMinute: number; endMinute: number }[];
}

const weekdays = (from: number, to: number, startHour: number, endHour: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => ({
    weekday: from + index,
    startMinute: startHour * 60,
    endMinute: endHour * 60,
  }));

const rules = {
  bufferBeforeMinutes: 0,
  noticeMinutes: 24 * 60,
  horizonDays: 60,
  dailyCap: null,
  cancelUntilHours: 48,
};

export const demoBooking: Record<'a' | 'b', DemoBooking> = {
  a: {
    types: [
      {
        ...rules,
        name: 'Familienshooting',
        description: 'Eineinhalb Stunden im Studio, mit Zeit zum Ankommen.',
        durationMinutes: 90,
        bufferAfterMinutes: 30,
        stepMinutes: 60,
        location: 'Im Atelier',
        amountMinor: 29_000,
        currency: 'EUR',
      },
      {
        ...rules,
        name: 'Business-Porträt',
        description: 'Ein Porträt für Website und Profil, in einer Dreiviertelstunde.',
        durationMinutes: 45,
        bufferAfterMinutes: 15,
        stepMinutes: 60,
        location: 'Im Atelier',
        amountMinor: 19_000,
        currency: 'EUR',
      },
    ],
    hours: weekdays(1, 5, 9, 17),
  },
  b: {
    types: [
      {
        ...rules,
        name: 'Portrait session',
        description: 'An hour by the harbour or in the studio.',
        durationMinutes: 60,
        bufferAfterMinutes: 30,
        stepMinutes: 60,
        location: 'Harbour Light Studio (demo), 3 Quay Lane',
        amountMinor: 18_000,
        currency: 'GBP',
      },
      {
        ...rules,
        name: 'Mini session',
        description: 'Twenty minutes, one look, ten photographs.',
        durationMinutes: 20,
        bufferAfterMinutes: 10,
        stepMinutes: 30,
        location: 'Harbour Light Studio (demo), 3 Quay Lane',
        amountMinor: 6_500,
        currency: 'GBP',
      },
    ],
    hours: weekdays(2, 6, 10, 18),
  },
};
