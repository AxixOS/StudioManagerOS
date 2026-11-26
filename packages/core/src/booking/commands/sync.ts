/**
 * A studio's Google calendar (ADR 0048). A person connects and disconnects it;
 * the jobs app exchanges the code, reads the busy times and records how that
 * went. The commands hold sealed strings and never open them: only the jobs
 * app has the key.
 */
import { CALENDAR_STATUSES, queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { bookableTypes, busyTimesAreFresh } from './busy.ts';

/** A busy diary two years ahead, the furthest a booking type reaches, with room to spare. */
const MAX_BUSY = 10_000;
/** Read this far even before anything can be booked, so the first booking type finds it read. */
const DEFAULT_READ_AHEAD_DAYS = 60;

export const calendarStatus = defineCommand({
  name: 'calendar.status',
  summary:
    'Say whether the studio’s Google calendar is connected, when it was last read, and why it failed if it did.',
  input: z.strictObject({}),
  output: z.strictObject({
    connection: z
      .strictObject({
        status: z.enum(CALENDAR_STATUSES),
        lastReadAt: z.iso.datetime().nullable(),
        failure: z.string().nullable(),
        busy: z.int(),
        /** Whether the booking page offers times: read lately, and the last read worked. */
        fresh: z.boolean(),
      })
      .nullable(),
  }),
  permission: 'booking:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const connection = await queries.booking.findCalendarConnection(ctx.tx);
    if (connection === undefined) return { connection: null };
    return {
      connection: {
        status: connection.status,
        lastReadAt: connection.lastReadAt?.toISOString() ?? null,
        failure: connection.failure,
        busy: await queries.booking.countCalendarBusy(ctx.tx, ctx.now),
        fresh: await busyTimesAreFresh(ctx.tx, ctx.now),
      },
    };
  },
});

export const calendarConnect = defineCommand({
  name: 'calendar.connect',
  summary:
    'Connect the studio’s Google calendar with the one-time code Google sent back. A job finishes it.',
  input: z.strictObject({ sealedCode: z.string().min(20).max(4_000), redirectUri: z.url() }),
  output: z.strictObject({ connecting: z.literal(true) }),
  permission: 'calendar:connect',
  effect: 'write',
  category: 'credentials',
  // The sealed code is a credential: the audit log keeps that it happened.
  redact: () => ({}),
  async handler(ctx, input) {
    const connection = await queries.booking.saveCalendarConnection(ctx.tx, {
      studioId: ctx.studioId,
      sealedCode: input.sealedCode,
      redirectUri: input.redirectUri,
      connectedBy: actorId(ctx.actor),
      now: ctx.now,
    });
    ctx.entity('calendar-connection', connection.id);
    await ctx.emit('calendar/connect.requested', { studioId: ctx.studioId });
    return { connecting: true as const };
  },
});

export const calendarDisconnect = defineCommand({
  name: 'calendar.disconnect',
  summary:
    'Disconnect the studio’s Google calendar: its token and the busy times read from it are gone at once.',
  input: z.strictObject({}),
  output: z.strictObject({ disconnected: z.boolean() }),
  permission: 'calendar:connect',
  effect: 'write',
  category: 'credentials',
  async handler(ctx) {
    const removed = await queries.booking.removeCalendarConnection(ctx.tx);
    return { disconnected: removed };
  },
});

export const calendarConnection = defineCommand({
  name: 'calendar.connection',
  summary: 'Load what the jobs app needs to read the studio’s Google calendar.',
  input: z.strictObject({}),
  output: z.strictObject({
    connection: z
      .strictObject({
        status: z.enum(CALENDAR_STATUSES),
        sealedCode: z.string().nullable(),
        sealedToken: z.string().nullable(),
        redirectUri: z.string(),
        /** How far ahead to read: as far as the studio lets anybody book, and a day more. */
        readAheadDays: z.int().min(1),
      })
      .nullable(),
  }),
  permission: 'calendar:sync',
  effect: 'read',
  category: 'credentials',
  async handler(ctx) {
    const connection = await queries.booking.findCalendarConnection(ctx.tx);
    if (connection === undefined) return { connection: null };
    const horizons = (await bookableTypes(ctx.tx)).map(({ type }) => type.horizonDays);
    return {
      connection: {
        status: connection.status,
        sealedCode: connection.sealedCode,
        sealedToken: connection.sealedToken,
        redirectUri: connection.redirectUri,
        readAheadDays: Math.max(DEFAULT_READ_AHEAD_DAYS, ...horizons) + 1,
      },
    };
  },
});

export const calendarRecordToken = defineCommand({
  name: 'calendar.record-token',
  summary: 'Keep the sealed refresh token a one-time code was exchanged for, and forget the code.',
  input: z.strictObject({ sealedToken: z.string().min(20).max(4_000) }),
  output: z.strictObject({ recorded: z.literal(true) }),
  permission: 'calendar:sync',
  effect: 'write',
  category: 'credentials',
  redact: () => ({}),
  async handler(ctx, { sealedToken }) {
    if (!(await queries.booking.recordCalendarToken(ctx.tx, sealedToken, ctx.now))) {
      throw new CommandError('not_found', 'calendar_connection');
    }
    return { recorded: true as const };
  },
});

export const calendarRecordBusy = defineCommand({
  name: 'calendar.record-busy',
  summary: 'Replace the busy times read from the studio’s Google calendar with the ones read now.',
  input: z.strictObject({
    busy: z.array(z.strictObject({ start: z.iso.datetime(), end: z.iso.datetime() })).max(MAX_BUSY),
  }),
  output: z.strictObject({ busy: z.int() }),
  permission: 'calendar:sync',
  effect: 'write',
  // How many, not when: the stretches are the studio's diary.
  redact: (input) => ({ busy: input.busy.length }),
  async handler(ctx, { busy }) {
    const kept = busy.filter((entry) => entry.start < entry.end);
    if (!(await queries.booking.replaceCalendarBusy(ctx.tx, ctx.studioId, kept, ctx.now))) {
      throw new CommandError('not_found', 'calendar_connection');
    }
    return { busy: kept.length };
  },
});

export const calendarRecordFailure = defineCommand({
  name: 'calendar.record-failure',
  summary: 'Record that reading the studio’s Google calendar failed, with a code that says why.',
  input: z.strictObject({
    failure: z.enum([
      'google_unreachable',
      'google_refused',
      'google_answer_unreadable',
      'token_unreadable',
    ]),
  }),
  output: z.strictObject({ recorded: z.literal(true) }),
  permission: 'calendar:sync',
  effect: 'write',
  async handler(ctx, { failure }) {
    await queries.booking.recordCalendarFailure(ctx.tx, failure, ctx.now);
    return { recorded: true as const };
  },
});
