/**
 * A studio's public MCP server (ADR 0057): what a customer's AI assistant may
 * do with a studio it found. It sees what the site's pages show (the bookable
 * types with their prices, the free times, the vouchers on sale), asks for a
 * time, which the studio books or not, and gets a link to buy a voucher on the
 * studio's own page. It never sees anybody's details.
 */
import { commands } from '@studio/core';
import { seal } from '@studio/core/booking';
import type { McpPublicActor } from '@studio/core/kernel';
import { orderPageRef, VOUCHER_PAGE_PREFIX } from '@studio/core/vouchers';
import { getEnv } from '@studio/config/env';
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { callTool, type CallContext } from './tool-call.ts';

/** Where Stripe sends a voucher's buyer back to: the purpose every checkout's return is sealed with. */
const RETURN_PURPOSE = 'checkout-return';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function publicServer(context: {
  actor: McpPublicActor;
  studioName: string;
  /** The site's own origin, e.g. `https://studio.example`. */
  origin: string;
}): McpServer {
  const call: CallContext = {
    studioId: context.actor.studioId,
    server: 'public',
    caller: context.actor.sender ?? 'anonymous',
    userId: null,
    clientId: null,
    actor: context.actor,
  };
  const server = new McpServer({ name: context.studioName, version: '1.0.0' });

  server.registerTool(
    'list_sessions',
    {
      description: `The kinds of session ${context.studioName} takes bookings for: name, description, length in minutes, place and price. Prices are in minor units with their currency: "24000 EUR" is €240.00.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    () =>
      callTool(
        call,
        'list_sessions',
        commands.booking.availability,
        {},
        {
          shape: (output) => ({ types: (output as { types: unknown }).types }),
        },
      ),
  );

  server.registerTool(
    'free_times',
    {
      description: `The free days of one kind of session at ${context.studioName}, or the free start times of one day, on the studio's clock. Name the session by the key list_sessions gives.`,
      inputSchema: z.object({
        session: z.string().max(80).describe('The key of the session, from list_sessions.'),
        day: z.string().regex(DAY).optional().describe('A day, YYYY-MM-DD, for its start times.'),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ session, day }) =>
      callTool(
        call,
        'free_times',
        commands.booking.availability,
        { typeKey: session, ...(day === undefined ? {} : { day }) },
        {
          shape: (output) => {
            const { timeZone, days, times } = output as {
              timeZone: string;
              days: unknown;
              times: unknown;
            };
            return { timeZone, days, times };
          },
        },
      ),
  );

  server.registerTool(
    'ask_for_time',
    {
      description: `Ask ${context.studioName} for a free start time of one kind of session, for the person you act for. Nothing is booked: the studio books it, or not, and then writes to the person by email.`,
      inputSchema: z.object({
        session: z.string().max(80).describe('The key of the session, from list_sessions.'),
        start: z.iso.datetime().describe('A free start time, as free_times gives it.'),
        name: z.string().min(1).max(200),
        email: z.email(),
        phone: z.string().max(40).optional(),
        message: z.string().max(5_000).optional(),
      }),
    },
    ({ session, start, name, email, phone, message }) =>
      callTool(call, 'ask_for_time', commands.booking.ask, {
        typeKey: session,
        start,
        name,
        email,
        phone: phone ?? null,
        message: message ?? null,
      }),
  );

  server.registerTool(
    'list_vouchers',
    {
      description: `The gift vouchers ${context.studioName} sells: for a session, or for an amount, with their prices in minor units and their currency.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    () => callTool(call, 'list_vouchers', commands.voucher.shop, {}),
  );

  server.registerTool(
    'voucher_link',
    {
      description: `A link to buy one of ${context.studioName}'s vouchers on the studio's own site, where the buyer pays by card. Give the link to the person; nothing is bought until they pay.`,
      inputSchema: z.object({
        voucher: z.string().max(80).describe('The key of the voucher, from list_vouchers.'),
        amountMinor: z
          .int()
          .positive()
          .optional()
          .describe('For a voucher of an amount: one of the amounts it offers.'),
        buyerName: z.string().min(1).max(120),
        buyerEmail: z.email(),
        language: z.enum(['de', 'en']).default('en'),
      }),
    },
    ({ voucher, amountMinor, buyerName, buyerEmail, language }) => {
      const secret = getEnv().AUTH_SECRET;
      return callTool(
        call,
        'voucher_link',
        commands.voucher.order,
        {
          productKey: voucher,
          amountMinor: amountMinor ?? null,
          buyerName,
          buyerEmail,
          recipientName: null,
          recipientEmail: null,
          message: null,
          sendOn: null,
          couponCode: null,
          locale: language,
          // A buyer who leaves the payment page comes back to the studio's site.
          sealedReturn: seal(secret, `${context.origin}/`, RETURN_PURPOSE),
        },
        {
          // The order's ids stay here: the person is given the address of the studio's own page.
          shape: (output) => ({
            link: `${context.origin}${VOUCHER_PAGE_PREFIX}${orderPageRef(secret, (output as { checkoutId: string }).checkoutId)}`,
          }),
        },
      );
    },
  );

  return server;
}
