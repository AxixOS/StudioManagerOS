import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { clients } from './clients.ts';
import { leads } from './leads.ts';
import { studios } from './studios.ts';

export const APPOINTMENT_STATUSES = ['confirmed', 'cancelled'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** How a session came to be: booked on the site, entered in the admin. */
export const APPOINTMENT_SOURCES = ['booking', 'manual'] as const;
export type AppointmentSource = (typeof APPOINTMENT_SOURCES)[number];

/**
 * Something a visitor can book (ADR 0047): a family session, a business
 * portrait. Its rules say how long it takes, what has to stay free around it,
 * how soon and how far ahead it can be booked, how many fit in a day, and
 * until when a client may cancel or move it themselves.
 */
export const bookingTypes = pgTable(
  'booking_types',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    name: text('name').notNull(),
    description: text('description'),
    durationMinutes: integer('duration_minutes').notNull(),
    bufferBeforeMinutes: integer('buffer_before_minutes').notNull().default(0),
    bufferAfterMinutes: integer('buffer_after_minutes').notNull().default(0),
    noticeMinutes: integer('notice_minutes').notNull().default(1440),
    horizonDays: integer('horizon_days').notNull().default(90),
    dailyCap: integer('daily_cap'),
    stepMinutes: integer('step_minutes').notNull().default(60),
    /** Where it happens, as the studio writes it: "In the studio", "On location". */
    location: text('location'),
    /** A price as the studio states it: whole minor units and a currency, or none. */
    amountMinor: integer('amount_minor'),
    currency: text('currency'),
    /** Until how many hours before a client may cancel or move it themselves (Matt, 18 Nov 2026). */
    cancelUntilHours: integer('cancel_until_hours').notNull().default(48),
    /** Off: kept, but not offered on the site. */
    bookable: boolean('bookable').notNull().default(true),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('booking_types_studio_id_id_key').on(table.studioId, table.id),
    check('booking_types_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
    check('booking_types_duration', sql`${table.durationMinutes} between 5 and 1440`),
    check(
      'booking_types_buffers',
      sql`${table.bufferBeforeMinutes} between 0 and 480 and ${table.bufferAfterMinutes} between 0 and 480`,
    ),
    check('booking_types_notice', sql`${table.noticeMinutes} between 0 and 43200`),
    check('booking_types_horizon', sql`${table.horizonDays} between 1 and 730`),
    check(
      'booking_types_cap',
      sql`${table.dailyCap} is null or ${table.dailyCap} between 1 and 50`,
    ),
    check('booking_types_step', sql`${table.stepMinutes} between 5 and 240`),
    check('booking_types_cancel_until', sql`${table.cancelUntilHours} between 0 and 720`),
    check(
      'booking_types_price_is_whole',
      sql`(${table.amountMinor} is null and ${table.currency} is null) or (coalesce(${table.amountMinor}, 0) > 0 and coalesce(${table.currency}, '') ~ '^[A-Z]{3}$')`,
    ),
  ],
);

/** When the studio can be booked: one row per weekday window, on the studio's clock. */
export const openingHours = pgTable(
  'opening_hours',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** 1 Monday … 7 Sunday. */
    weekday: integer('weekday').notNull(),
    startMinute: integer('start_minute').notNull(),
    endMinute: integer('end_minute').notNull(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('opening_hours_studio_id_id_key').on(table.studioId, table.id),
    check('opening_hours_weekday', sql`${table.weekday} between 1 and 7`),
    check(
      'opening_hours_window',
      sql`${table.startMinute} >= 0 and ${table.endMinute} <= 1440 and ${table.startMinute} < ${table.endMinute}`,
    ),
  ],
);

/** A stretch the studio cannot be booked: a holiday, a wedding elsewhere. */
export const blockedTimes = pgTable(
  'blocked_times',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    /** The studio's own words. They never leave the admin. */
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('blocked_times_studio_id_id_key').on(table.studioId, table.id),
    check('blocked_times_ends_after_start', sql`${table.endsAt} > ${table.startsAt}`),
    index('blocked_times_when_idx').on(table.studioId, table.startsAt),
  ],
);

/**
 * A session in the studio's calendar: booked by a client on the site, or
 * entered by a person. A cancelled one stays, and blocks nothing.
 */
export const appointments = pgTable(
  'appointments',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    bookingTypeId: uuid('booking_type_id'),
    clientId: uuid('client_id'),
    leadId: uuid('lead_id'),
    title: text('title').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    location: text('location'),
    /** What the client wrote when booking, or the studio's own notes. */
    notes: text('notes'),
    status: text('status').$type<AppointmentStatus>().notNull().default('confirmed'),
    source: text('source').$type<AppointmentSource>().notNull(),
    /** The hash of the client's link to manage the booking. The link itself is never stored. */
    manageTokenHash: text('manage_token_hash'),
    confirmationSentAt: timestamp('confirmation_sent_at', { withTimezone: true }),
    reminderSentAt: timestamp('reminder_sent_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    /** user | visitor (the client, by their link) */
    cancelledByType: text('cancelled_by_type'),
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('appointments_studio_id_id_key').on(table.studioId, table.id),
    check('appointments_title_is_not_empty', sql`length(btrim(${table.title})) > 0`),
    check('appointments_ends_after_start', sql`${table.endsAt} > ${table.startsAt}`),
    check('appointments_status_is_known', sql`${table.status} in ('confirmed', 'cancelled')`),
    check('appointments_source_is_known', sql`${table.source} in ('booking', 'manual')`),
    check(
      'appointments_cancelled_says_when',
      sql`(${table.status} = 'cancelled') = (${table.cancelledAt} is not null)`,
    ),
    uniqueIndex('appointments_manage_token').on(table.manageTokenHash),
    foreignKey({
      name: 'appointments_booking_type_fk',
      columns: [table.studioId, table.bookingTypeId],
      foreignColumns: [bookingTypes.studioId, bookingTypes.id],
    }),
    foreignKey({
      name: 'appointments_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    foreignKey({
      name: 'appointments_lead_fk',
      columns: [table.studioId, table.leadId],
      foreignColumns: [leads.studioId, leads.id],
    }),
    index('appointments_when_idx').on(table.studioId, table.startsAt),
  ],
);

export const CALENDAR_STATUSES = ['connecting', 'connected', 'failing'] as const;
export type CalendarStatus = (typeof CALENDAR_STATUSES)[number];

/**
 * A studio's connection to its Google calendar (ADR 0048): one per studio.
 * What it holds is sealed with a key only the app has; a copy of the database
 * opens no calendar.
 */
export const calendarConnections = pgTable(
  'calendar_connections',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    status: text('status').$type<CalendarStatus>().notNull().default('connecting'),
    /** The one-time code Google sent back, sealed, until the job has exchanged it. */
    sealedCode: text('sealed_code'),
    /** The refresh token, sealed. */
    sealedToken: text('sealed_token'),
    /** Where the code was sent back to: Google asks for the same address when it is exchanged. */
    redirectUri: text('redirect_uri').notNull(),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }),
    /** A code, never Google's words: why the last read failed. */
    failure: text('failure'),
    connectedBy: text('connected_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('calendar_connections_studio_id_id_key').on(table.studioId, table.id),
    unique('calendar_connections_one_per_studio').on(table.studioId),
    check(
      'calendar_connections_status_is_known',
      sql`${table.status} in ('connecting', 'connected', 'failing')`,
    ),
  ],
);

/** A stretch the studio's Google calendar says is busy: nothing more of the event is kept. */
export const calendarBusy = pgTable(
  'calendar_busy',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('calendar_busy_studio_id_id_key').on(table.studioId, table.id),
    check('calendar_busy_ends_after_start', sql`${table.endsAt} > ${table.startsAt}`),
    index('calendar_busy_when_idx').on(table.studioId, table.startsAt),
  ],
);
