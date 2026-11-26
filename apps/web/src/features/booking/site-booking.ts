/**
 * Booking on a studio's public site (ADR 0047). The page's own route hands
 * the request here: what the booking block needs to draw the free times as
 * they are now, a booking that is posted, and a client's own link to a booking.
 */
import { commands } from '@studio/core';
import { MANAGE_TOKEN } from '@studio/core/booking';
import { isCommandError, type SiteVisitorActor } from '@studio/core/kernel';
import { campaignFrom, readStamp, senderOf } from '@studio/core/leads';
import type { Block } from '@studio/core/site';
import { getEnv } from '@studio/config/env';
import {
  BOOKING_FIELDS,
  FORM_FIELDS,
  type BookingContext,
  type FormContext,
  type ManagedBooking,
} from '@studio/site-blocks';
import { getKernel } from '@/server/kernel.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[a-z0-9-]{1,80}$/;
/** The query parameter that says which booking block just booked. */
export const BOOKED_PARAM = 'booked';
/** Where a client's link to a booking lives on the studio's site. */
export const MANAGE_PREFIX = '/_booking/';

type Refused = NonNullable<BookingContext['refused']>;

/** What the booking blocks of a page need, or nothing if the page has none. */
export async function bookingContextFor(
  url: URL,
  forms: FormContext,
  blocks: readonly Block[],
  visitor: SiteVisitorActor,
  /** A booking handed back, and where the studio's booking terms are (ADR 0049). */
  { refused, termsPath }: { refused: Refused | undefined; termsPath: string | null },
): Promise<BookingContext | undefined> {
  if (!blocks.some((block) => block.type === 'booking')) return undefined;
  const type = url.searchParams.get('type');
  const day = url.searchParams.get('day');
  const result = await getKernel().run(
    commands.booking.availability,
    {
      ...(type !== null && KEY.test(type) ? { typeKey: type } : {}),
      ...(day !== null && DAY.test(day) ? { day } : {}),
    },
    visitor,
  );
  if (result.status !== 'done') return undefined;
  const booked = url.searchParams.get(BOOKED_PARAM);
  return {
    availability: result.output,
    ...(day !== null && DAY.test(day) && result.output.chosen !== null ? { day } : {}),
    action: forms.action,
    stamp: forms.stamp,
    campaign: forms.campaign,
    ...(booked !== null && /^[a-z][a-z0-9-]{0,39}$/.test(booked)
      ? { booked: { block: booked } }
      : {}),
    ...(refused === undefined ? {} : { refused }),
    ...(termsPath === null ? {} : { termsPath }),
  };
}

const text = (data: FormData, name: string): string => {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
};

export type BookingAnswer =
  { kind: 'booked'; block: string } | { kind: 'refused'; refused: Refused };

/** A booking posted from a booking block: booked, or handed back with why. */
export async function handInBooking(
  request: Request,
  data: FormData,
  address: string,
  block: Extract<Block, { type: 'booking' }>,
  visitor: SiteVisitorActor,
): Promise<BookingAnswer> {
  const now = new Date();
  const secret = getEnv().AUTH_SECRET;
  const values = {
    start: text(data, BOOKING_FIELDS.start),
    name: text(data, FORM_FIELDS.name),
    email: text(data, FORM_FIELDS.email),
    phone: text(data, FORM_FIELDS.phone),
    message: text(data, FORM_FIELDS.message),
  };
  const tags = Object.fromEntries(
    [...data.entries()].flatMap(([name, value]) =>
      name.startsWith('utm_') && typeof value === 'string' ? [[name, value]] : [],
    ),
  );
  const sender = senderOf(secret, request.headers, now);
  try {
    await getKernel().run(
      commands.booking.request,
      {
        typeKey: text(data, BOOKING_FIELDS.type),
        start: values.start,
        name: values.name,
        email: values.email,
        phone: values.phone.trim() === '' ? null : values.phone,
        message: values.message.trim() === '' ? null : values.message,
        pagePath: address,
        campaign: campaignFrom(new URLSearchParams(tags)),
        hiddenField: text(data, FORM_FIELDS.hidden).slice(0, 2_000),
        filledInMs: readStamp(secret, text(data, FORM_FIELDS.stamp), now),
      },
      sender === undefined ? visitor : { ...visitor, sender },
    );
    return { kind: 'booked', block: block.id };
  } catch (error) {
    if (isCommandError(error, 'conflict') || isCommandError(error, 'not_found')) {
      return { kind: 'refused', refused: { block: block.id, taken: true, values, problems: {} } };
    }
    if (!isCommandError(error, 'invalid_input')) throw error;
    const problems: Refused['problems'] = {};
    for (const issue of error.issues) {
      const field = issue.path.split('.')[0];
      if (field === 'name' || field === 'email' || field === 'phone' || field === 'message') {
        problems[field] ??= issue.code;
      }
      // A time that was not one of the offered ones is "taken" for the visitor.
      if (field === 'start')
        return { kind: 'refused', refused: { block: block.id, taken: true, values, problems: {} } };
    }
    return { kind: 'refused', refused: { block: block.id, taken: false, values, problems } };
  }
}

/** The token of a client's link, if the address is one. */
export function manageTokenOf(address: string): string | undefined {
  if (!address.startsWith(MANAGE_PREFIX)) return undefined;
  const token = address.slice(MANAGE_PREFIX.length);
  return MANAGE_TOKEN.test(token) ? token : '';
}

/** A booking as its client's link shows it, or nothing for a link that opens none. */
export async function managedBooking(
  token: string,
  day: string | null,
  visitor: SiteVisitorActor,
): Promise<ManagedBooking | undefined> {
  if (token === '') return undefined;
  try {
    const result = await getKernel().run(
      commands.booking.manage,
      { token, ...(day !== null && DAY.test(day) ? { day } : {}) },
      visitor,
    );
    return result.status === 'done' ? result.output : undefined;
  } catch (error) {
    if (isCommandError(error)) return undefined;
    throw error;
  }
}

const MANAGE_DONE = ['cancelled', 'moved', 'taken', 'too-late'] as const;
export type ManageDone = (typeof MANAGE_DONE)[number];

export const isManageDone = (value: string | null): value is ManageDone =>
  value !== null && (MANAGE_DONE as readonly string[]).includes(value);

/** A client's cancel or move, posted from their link's page. */
export async function handInManage(
  data: FormData,
  token: string,
  visitor: SiteVisitorActor,
): Promise<ManageDone> {
  const what = text(data, 'manage');
  try {
    if (what === 'cancel') {
      await getKernel().run(commands.booking.cancelOwn, { token }, visitor);
      return 'cancelled';
    }
    await getKernel().run(commands.booking.moveOwn, { token, start: text(data, 'start') }, visitor);
    return 'moved';
  } catch (error) {
    if (isCommandError(error, 'conflict'))
      return error.reason === 'too_late_to_change' ? 'too-late' : 'taken';
    if (isCommandError(error)) return 'taken';
    throw error;
  }
}
