/**
 * What a studio offers to be booked, and when it can be (ADR 0047): booking
 * types with their rules, the weekly hours, and times that are blocked.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { currencySchema } from '../../studios/domain/settings.ts';

const minutes = (max: number) => z.int().min(0, 'too_small').max(max, 'too_big');
const text = (max: number, code: string) =>
  z
    .string()
    .trim()
    .max(max, code)
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value));

export const bookingTypeInput = z.strictObject({
  name: z.string().trim().min(1, 'name_missing').max(120, 'name_too_long'),
  description: text(400, 'description_too_long'),
  durationMinutes: z.int().min(5, 'too_small').max(1440, 'too_big'),
  bufferBeforeMinutes: minutes(480),
  bufferAfterMinutes: minutes(480),
  noticeMinutes: minutes(43_200),
  horizonDays: z.int().min(1, 'too_small').max(730, 'too_big'),
  dailyCap: z.int().min(1, 'too_small').max(50, 'too_big').nullable(),
  stepMinutes: z.int().min(5, 'too_small').max(240, 'too_big'),
  location: text(200, 'location_too_long'),
  price: z
    .strictObject({
      amountMinor: z.int().min(1, 'price_missing').max(100_000_000, 'price_too_high'),
      currency: currencySchema,
    })
    .nullable(),
  /** Until how many hours before a client may cancel or move it themselves (Matt, 18 Nov 2026). */
  cancelUntilHours: z.int().min(0, 'too_small').max(720, 'too_big'),
  bookable: z.boolean(),
});

export const bookingTypeDto = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  durationMinutes: z.int(),
  bufferBeforeMinutes: z.int(),
  bufferAfterMinutes: z.int(),
  noticeMinutes: z.int(),
  horizonDays: z.int(),
  dailyCap: z.int().nullable(),
  stepMinutes: z.int(),
  location: z.string().nullable(),
  price: z.strictObject({ amountMinor: z.int(), currency: z.string() }).nullable(),
  cancelUntilHours: z.int(),
  bookable: z.boolean(),
});
export type BookingTypeDto = z.infer<typeof bookingTypeDto>;

export function toBookingTypeDto(type: queries.booking.BookingType): BookingTypeDto {
  return {
    id: type.id,
    name: type.name,
    description: type.description,
    durationMinutes: type.durationMinutes,
    bufferBeforeMinutes: type.bufferBeforeMinutes,
    bufferAfterMinutes: type.bufferAfterMinutes,
    noticeMinutes: type.noticeMinutes,
    horizonDays: type.horizonDays,
    dailyCap: type.dailyCap,
    stepMinutes: type.stepMinutes,
    location: type.location,
    price:
      type.amountMinor === null || type.currency === null
        ? null
        : { amountMinor: type.amountMinor, currency: type.currency },
    cancelUntilHours: type.cancelUntilHours,
    bookable: type.bookable,
  };
}

const fieldsOf = ({ price, ...rest }: z.output<typeof bookingTypeInput>) => ({
  ...rest,
  amountMinor: price?.amountMinor ?? null,
  currency: price?.currency ?? null,
});

const found = (type: queries.booking.BookingType | undefined): queries.booking.BookingType => {
  if (type === undefined) throw new CommandError('not_found', 'booking_type');
  return type;
};

export const bookingTypeList = defineCommand({
  name: 'booking-type.list',
  summary: 'List what the studio offers to be booked, with the rules of each.',
  input: z.strictObject({}),
  output: z.strictObject({ types: z.array(bookingTypeDto) }),
  permission: 'booking:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    return { types: (await queries.booking.listBookingTypes(ctx.tx)).map(toBookingTypeDto) };
  },
});

export const bookingTypeAdd = defineCommand({
  name: 'booking-type.add',
  summary: 'Add something visitors can book, with how long it takes and when it can be booked.',
  input: bookingTypeInput,
  output: bookingTypeDto,
  permission: 'booking:edit',
  effect: 'write',
  async handler(ctx, input) {
    const type = await queries.booking.insertBookingType(ctx.tx, {
      studioId: ctx.studioId,
      ...fieldsOf(input),
      now: ctx.now,
    });
    ctx.entity('booking-type', type.id);
    return toBookingTypeDto(type);
  },
});

export const bookingTypeUpdate = defineCommand({
  name: 'booking-type.update',
  summary: 'Change a booking type’s rules. Bookings already made keep their times.',
  input: bookingTypeInput.extend({ bookingTypeId: z.uuid() }),
  output: bookingTypeDto,
  permission: 'booking:edit',
  effect: 'write',
  async handler(ctx, { bookingTypeId, ...input }) {
    const type = found(
      await queries.booking.updateBookingType(ctx.tx, bookingTypeId, fieldsOf(input), ctx.now),
    );
    ctx.entity('booking-type', type.id);
    return toBookingTypeDto(type);
  },
});

export const bookingTypeRemove = defineCommand({
  name: 'booking-type.remove',
  summary: 'Take a booking type off the site. Its bookings stay, and it can be put back.',
  input: z.strictObject({ bookingTypeId: z.uuid(), removed: z.boolean() }),
  output: bookingTypeDto,
  permission: 'booking:edit',
  effect: 'write',
  async handler(ctx, { bookingTypeId, removed }) {
    const type = found(
      await queries.booking.setBookingTypeRemoved(ctx.tx, bookingTypeId, removed, ctx.now),
    );
    ctx.entity('booking-type', type.id);
    return toBookingTypeDto(type);
  },
});

const window = z
  .strictObject({
    weekday: z.int().min(1).max(7),
    startMinute: z.int().min(0).max(1439),
    endMinute: z.int().min(1).max(1440),
  })
  .refine((w) => w.startMinute < w.endMinute, {
    message: 'ends_before_it_starts',
    path: ['endMinute'],
  });

const blockDto = z.strictObject({
  id: z.uuid(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  note: z.string().nullable(),
});

export const bookingHours = defineCommand({
  name: 'booking.hours',
  summary:
    'Show when the studio can be booked: its weekly hours and the times blocked from now on.',
  input: z.strictObject({}),
  output: z.strictObject({
    hours: z.array(z.strictObject({ weekday: z.int(), startMinute: z.int(), endMinute: z.int() })),
    blocked: z.array(blockDto),
  }),
  permission: 'booking:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const far = new Date(ctx.now.getTime() + 2 * 365 * 86_400_000);
    return {
      hours: (await queries.booking.listOpeningHours(ctx.tx)).map(
        ({ weekday, startMinute, endMinute }) => ({
          weekday,
          startMinute,
          endMinute,
        }),
      ),
      blocked: (await queries.booking.blockedBetween(ctx.tx, ctx.now, far)).map((block) => ({
        id: block.id,
        startsAt: block.startsAt.toISOString(),
        endsAt: block.endsAt.toISOString(),
        note: block.note,
      })),
    };
  },
});

export const bookingSetHours = defineCommand({
  name: 'booking.set-hours',
  summary: 'Set the studio’s weekly hours: when, on each day, it can be booked.',
  input: z.strictObject({ hours: z.array(window).max(50) }),
  output: z.strictObject({ windows: z.int() }),
  permission: 'booking:edit',
  effect: 'write',
  async handler(ctx, { hours }) {
    const written = await queries.booking.replaceOpeningHours(ctx.tx, ctx.studioId, hours);
    return { windows: written.length };
  },
});

export const blockedTimeAdd = defineCommand({
  name: 'blocked-time.add',
  summary: 'Block a stretch of time from bookings: a holiday, a job elsewhere.',
  input: z
    .strictObject({
      startsAt: z.iso.datetime(),
      endsAt: z.iso.datetime(),
      note: text(200, 'note_too_long'),
    })
    .refine((b) => b.startsAt < b.endsAt, { message: 'ends_before_it_starts', path: ['endsAt'] }),
  output: blockDto,
  permission: 'booking:edit',
  effect: 'write',
  async handler(ctx, input) {
    const block = await queries.booking.insertBlockedTime(ctx.tx, {
      studioId: ctx.studioId,
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
      note: input.note,
      now: ctx.now,
    });
    ctx.entity('blocked-time', block.id);
    return {
      id: block.id,
      startsAt: block.startsAt.toISOString(),
      endsAt: block.endsAt.toISOString(),
      note: block.note,
    };
  },
});

export const blockedTimeRemove = defineCommand({
  name: 'blocked-time.remove',
  summary: 'Free a blocked stretch of time for bookings again.',
  input: z.strictObject({ blockedTimeId: z.uuid() }),
  output: z.strictObject({ removed: z.literal(true) }),
  permission: 'booking:edit',
  effect: 'write',
  async handler(ctx, { blockedTimeId }) {
    const block = await queries.booking.deleteBlockedTime(ctx.tx, blockedTimeId);
    if (block === undefined) throw new CommandError('not_found', 'blocked_time');
    ctx.entity('blocked-time', block.id);
    return { removed: true as const };
  },
});
