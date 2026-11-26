/**
 * A studio's own Stripe account (ADRs 0009, 0051). The owner asks to connect;
 * the jobs app creates the account and an onboarding link and records them;
 * the admin follows the link once. Whether the account can take cards is read
 * from Stripe by the jobs app, never assumed. No key of the studio's is held.
 */
import { CARD_PAYMENT_STATES, queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';

const STRIPE_FAILURES = [
  'stripe_unavailable',
  'stripe_refused',
  'stripe_answer_unreadable',
  'account_missing',
] as const;

export const paymentsStatus = defineCommand({
  name: 'payments.status',
  summary:
    'Say whether the studio’s Stripe account is connected, whether it can take card payments, and whether receipts are on.',
  input: z.strictObject({}),
  output: z.strictObject({
    account: z
      .strictObject({
        connected: z.boolean(),
        cardPayments: z.enum(CARD_PAYMENT_STATES),
        requirementsDue: z.int(),
        /** A link was asked for and the jobs app has not made it yet. */
        preparing: z.boolean(),
        failure: z.enum(STRIPE_FAILURES).nullable(),
        checkedAt: z.iso.datetime().nullable(),
      })
      .nullable(),
    receiptsOn: z.boolean(),
  }),
  permission: 'invoicing:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const account = await queries.payments.findStripeAccount(ctx.tx);
    const settings = await queries.invoicing.findInvoiceSettings(ctx.tx);
    const failure = z.enum(STRIPE_FAILURES).safeParse(account?.failure);
    return {
      account:
        account === undefined
          ? null
          : {
              connected: account.accountId !== null,
              cardPayments: account.cardPayments,
              requirementsDue: account.requirementsDue,
              preparing: account.linkRequestedAt !== null,
              failure: failure.success ? failure.data : null,
              checkedAt: account.checkedAt?.toISOString() ?? null,
            },
      receiptsOn: (settings?.receiptsApprovalId ?? null) !== null,
    };
  },
});

export const paymentsConnect = defineCommand({
  name: 'payments.connect',
  summary:
    'Connect the studio’s own Stripe account, or go on with its onboarding: the jobs app prepares a link to Stripe.',
  input: z.strictObject({}),
  output: z.strictObject({ preparing: z.literal(true) }),
  permission: 'payments:connect',
  effect: 'write',
  category: 'credentials',
  async handler(ctx) {
    const account = await queries.payments.requestOnboardingLink(ctx.tx, {
      studioId: ctx.studioId,
      connectedBy: actorId(ctx.actor),
      now: ctx.now,
    });
    ctx.entity('stripe-account', account.id);
    await ctx.emit('payments/onboarding.requested', { studioId: ctx.studioId });
    return { preparing: true as const };
  },
});

export const paymentsTakeLink = defineCommand({
  name: 'payments.take-link',
  summary:
    'Hand over the onboarding link the jobs app made, once: a link to Stripe opens one time only.',
  input: z.strictObject({}),
  output: z.strictObject({
    url: z.url().nullable(),
    preparing: z.boolean(),
    failure: z.enum(STRIPE_FAILURES).nullable(),
  }),
  permission: 'payments:connect',
  effect: 'write',
  category: 'credentials',
  async handler(ctx) {
    const account = await queries.payments.findStripeAccount(ctx.tx);
    if (account === undefined) throw new CommandError('not_found', 'stripe_account');
    const failure = z.enum(STRIPE_FAILURES).safeParse(account.failure);
    const fresh =
      account.onboardingUrl !== null &&
      (account.onboardingUrlExpiresAt?.getTime() ?? 0) > ctx.now.getTime();
    if (account.onboardingUrl !== null)
      await queries.payments.forgetOnboardingLink(ctx.tx, ctx.now);
    return {
      url: fresh ? account.onboardingUrl : null,
      preparing: account.linkRequestedAt !== null,
      failure: failure.success ? failure.data : null,
    };
  },
});

export const paymentsCheck = defineCommand({
  name: 'payments.check',
  summary:
    'Ask the jobs app to read again from Stripe whether the studio’s account can take cards.',
  input: z.strictObject({}),
  output: z.strictObject({ checking: z.boolean() }),
  permission: 'invoicing:read',
  effect: 'write',
  async handler(ctx) {
    const account = await queries.payments.findStripeAccount(ctx.tx);
    if ((account?.accountId ?? null) === null) return { checking: false };
    await ctx.emit('payments/account.check-requested', { studioId: ctx.studioId });
    return { checking: true };
  },
});

export const paymentsAccount = defineCommand({
  name: 'payments.account',
  summary:
    'Load what the jobs app needs to create the studio’s Stripe account or an onboarding link.',
  input: z.strictObject({}),
  output: z.strictObject({
    account: z
      .strictObject({
        accountId: z.string().nullable(),
        linkRequested: z.boolean(),
        cardPayments: z.enum(CARD_PAYMENT_STATES),
      })
      .nullable(),
    studio: z.strictObject({
      slug: z.string(),
      name: z.string(),
      country: z.string(),
      currency: z.string(),
      locale: z.string(),
    }),
  }),
  permission: 'payments:sync',
  effect: 'read',
  category: 'credentials',
  async handler(ctx) {
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    const account = await queries.payments.findStripeAccount(ctx.tx);
    const settings = await queries.invoicing.findInvoiceSettings(ctx.tx);
    return {
      account:
        account === undefined
          ? null
          : {
              accountId: account.accountId,
              linkRequested: account.linkRequestedAt !== null,
              cardPayments: account.cardPayments,
            },
      studio: {
        slug: studio.slug,
        name: studio.name,
        country: settings?.country ?? 'AT',
        currency: studio.currency,
        locale: studio.defaultLocale,
      },
    };
  },
});

export const paymentsRecordAccount = defineCommand({
  name: 'payments.record-account',
  summary:
    'Record what Stripe answered about the studio’s account: its id once made, an onboarding link, or whether it can take cards.',
  input: z.strictObject({
    accountId: z
      .string()
      .regex(/^acct_[A-Za-z0-9_-]{1,200}$/)
      .optional(),
    link: z.strictObject({ url: z.url(), expiresAt: z.iso.datetime() }).optional(),
    state: z
      .strictObject({ cardPayments: z.enum(CARD_PAYMENT_STATES), requirementsDue: z.int().min(0) })
      .optional(),
  }),
  output: z.strictObject({ recorded: z.literal(true) }),
  permission: 'payments:sync',
  effect: 'write',
  category: 'credentials',
  // The link opens the studio's onboarding: the audit log keeps that it was made.
  redact: (input) => ({
    accountId: input.accountId,
    state: input.state,
    link: input.link !== undefined,
  }),
  async handler(ctx, input) {
    if ((await queries.payments.findStripeAccount(ctx.tx)) === undefined) {
      throw new CommandError('not_found', 'stripe_account');
    }
    if (input.accountId !== undefined) {
      await queries.payments.recordStripeAccountId(ctx.tx, input.accountId, ctx.now);
    }
    if (input.state !== undefined)
      await queries.payments.recordAccountState(ctx.tx, input.state, ctx.now);
    if (input.link !== undefined) {
      await queries.payments.recordOnboardingLink(
        ctx.tx,
        { url: input.link.url, expiresAt: new Date(input.link.expiresAt) },
        ctx.now,
      );
    }
    return { recorded: true as const };
  },
});

export const paymentsRecordFailure = defineCommand({
  name: 'payments.record-failure',
  summary:
    'Record that a call to Stripe for the studio’s account failed, with a code that says why.',
  input: z.strictObject({ failure: z.enum(STRIPE_FAILURES) }),
  output: z.strictObject({ recorded: z.literal(true) }),
  permission: 'payments:sync',
  effect: 'write',
  async handler(ctx, { failure }) {
    await queries.payments.recordStripeFailure(ctx.tx, failure, ctx.now);
    return { recorded: true as const };
  },
});
