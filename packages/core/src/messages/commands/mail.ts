/**
 * Studio email beyond sequences (ADR 0059): unsubscribing by the link in a
 * marketing email, filing what a client wrote back, reading a client's thread
 * and the inbox, and the studio's sending domain.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { hashMailToken, MAIL_TOKEN } from '../domain/tokens.ts';

export const messageUnsubscribe = defineCommand({
  name: 'message.unsubscribe',
  summary: 'Unsubscribe from a studio’s marketing email by the link in one.',
  input: z.strictObject({ token: z.string().max(64) }),
  // The same answer for a token that is not one: nobody learns what exists.
  output: z.strictObject({ unsubscribed: z.literal(true) }),
  permission: 'messages:read',
  effect: 'write',
  exposure: { siteForm: true },
  async handler(ctx, { token }) {
    if (!MAIL_TOKEN.test(token)) return { unsubscribed: true as const };
    const send = await queries.messages.sendByUnsubscribeHash(ctx.tx, hashMailToken(token));
    if (send === undefined) return { unsubscribed: true as const };
    const enrollment = await queries.messages.findEnrollment(ctx.tx, send.enrollmentId);
    if (enrollment?.clientId != null) {
      await queries.messages.setMarketingOptOut(ctx.tx, enrollment.clientId, ctx.now);
    }
    return { unsubscribed: true as const };
  },
});

export const messageReceive = defineCommand({
  name: 'message.receive',
  summary:
    'File an email the inbound provider received: in the thread of the client it answers, or of the client who wrote it.',
  input: z.strictObject({
    providerId: z.string().min(1).max(200),
    from: z.string().max(320),
    to: z.string().max(320),
    subject: z.string().max(500),
    text: z.string().max(100_000),
    receivedAt: z.iso.datetime(),
    /** The hash of the reply token the email was written to, if it was. */
    replyTokenHash: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .nullable(),
  }),
  output: z.strictObject({ filed: z.enum(['client', 'inbox', 'already']) }),
  permission: 'messages:deliver',
  effect: 'write',
  // What a client wrote stays in their thread; the audit keeps that something came in.
  redact: (input) => ({ providerId: input.providerId }),
  async handler(ctx, input) {
    let clientId =
      input.replyTokenHash === null
        ? undefined
        : await queries.messages.clientOfToken(ctx.tx, input.replyTokenHash);
    if (clientId === undefined) {
      const sender = /<([^>]+)>/.exec(input.from)?.[1] ?? input.from;
      const key = emailKey(sender);
      if (key !== null) clientId = (await queries.clients.findClientByEmailKey(ctx.tx, key))?.id;
    }
    const kept = await queries.messages.insertMessage(ctx.tx, {
      studioId: ctx.studioId,
      clientId: clientId ?? null,
      direction: 'in',
      fromAddress: input.from,
      toAddress: input.to,
      subject: input.subject.trim() === '' ? '(no subject)' : input.subject,
      text: input.text,
      providerId: input.providerId,
      at: new Date(input.receivedAt),
    });
    if (kept === undefined) return { filed: 'already' as const };
    ctx.entity('client-message', kept.id);
    return { filed: clientId === undefined ? ('inbox' as const) : ('client' as const) };
  },
});

const messageSchema = z.strictObject({
  id: z.uuid(),
  direction: z.enum(['in', 'out']),
  from: z.string(),
  to: z.string(),
  subject: z.string(),
  text: z.string(),
  at: z.iso.datetime(),
});

export const messageThread = defineCommand({
  name: 'message.thread',
  summary: 'Read the emails between the studio and one client, oldest first.',
  input: z.strictObject({ clientId: z.uuid() }),
  output: z.strictObject({ messages: z.array(messageSchema) }),
  permission: 'messages:read',
  effect: 'read',
  async handler(ctx, { clientId }) {
    const rows = await queries.messages.threadOf(ctx.tx, clientId);
    return {
      messages: rows.map((row) => ({
        id: row.id,
        direction: row.direction,
        from: row.fromAddress,
        to: row.toAddress,
        subject: row.subject,
        text: row.text,
        at: row.at.toISOString(),
      })),
    };
  },
});

export const messageInbox = defineCommand({
  name: 'message.inbox',
  summary: 'List the emails that came in, newest first, with the client each was filed for.',
  input: z.strictObject({}),
  output: z.strictObject({
    messages: z.array(
      z.strictObject({
        id: z.uuid(),
        client: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
        from: z.string(),
        subject: z.string(),
        preview: z.string(),
        at: z.iso.datetime(),
      }),
    ),
  }),
  permission: 'messages:read',
  effect: 'read',
  async handler(ctx) {
    const rows = await queries.messages.inbox(ctx.tx);
    return {
      messages: rows.map((row) => ({
        id: row.id,
        client:
          row.clientId === null ? null : { id: row.clientId, name: (row.clientName ?? '').trim() },
        from: row.fromAddress,
        subject: row.subject,
        preview: row.text.replace(/\s+/g, ' ').trim().slice(0, 160),
        at: row.at.toISOString(),
      })),
    };
  },
});

// ── The sending domain ──────────────────────────────────────────────────────

const domainSchema = z.strictObject({
  id: z.uuid(),
  domain: z.string(),
  status: z.enum(['requested', 'pending', 'verified', 'failed']),
  records: z.array(
    z.strictObject({ type: z.string(), name: z.string(), value: z.string(), status: z.string() }),
  ),
  checkedAt: z.iso.datetime().nullable(),
});

const asDomain = (row: queries.messages.SendingDomain): z.input<typeof domainSchema> => ({
  id: row.id,
  domain: row.domain,
  status: row.status,
  records: row.records,
  checkedAt: row.checkedAt?.toISOString() ?? null,
});

const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const messageDomain = defineCommand({
  name: 'message.domain',
  summary: "Read the studio's sending domain and the DNS records it needs.",
  input: z.strictObject({}),
  output: z.strictObject({ domain: domainSchema.nullable() }),
  permission: 'messages:read',
  effect: 'read',
  async handler(ctx) {
    const row = await queries.messages.studioDomain(ctx.tx);
    return { domain: row === undefined ? null : asDomain(row) };
  },
});

export const messageAddDomain = defineCommand({
  name: 'message.add-domain',
  summary:
    'Add the studio’s own domain to send email from; the email provider is asked for its records.',
  input: z.strictObject({
    domain: z.string().trim().toLowerCase().max(253).regex(DOMAIN, 'domain_invalid'),
  }),
  output: z.strictObject({ id: z.uuid() }),
  permission: 'messages:domain',
  effect: 'write',
  async handler(ctx, { domain }) {
    if ((await queries.messages.studioDomain(ctx.tx)) !== undefined) {
      throw new CommandError('conflict', 'domain_exists');
    }
    const row = await queries.messages.insertDomain(ctx.tx, {
      studioId: ctx.studioId,
      domain,
      status: 'requested',
    });
    await ctx.emit('mail/domain.requested', { studioId: ctx.studioId, domainId: row.id });
    ctx.entity('sending-domain', row.id);
    return { id: row.id };
  },
});

export const messageCheckDomain = defineCommand({
  name: 'message.check-domain',
  summary: 'Ask the email provider again whether the studio’s domain is verified.',
  input: z.strictObject({}),
  output: z.strictObject({ asked: z.literal(true) }),
  permission: 'messages:domain',
  effect: 'write',
  async handler(ctx) {
    const row = await queries.messages.studioDomain(ctx.tx);
    if (row === undefined) throw new CommandError('not_found', 'domain');
    await ctx.emit('mail/domain.requested', { studioId: ctx.studioId, domainId: row.id });
    ctx.entity('sending-domain', row.id);
    return { asked: true as const };
  },
});

export const messageDomainJob = defineCommand({
  name: 'message.domain-job',
  summary: 'Load the studio’s sending domain for the job that speaks to the email provider.',
  input: z.strictObject({ domainId: z.uuid() }),
  output: domainSchema.extend({ providerId: z.string().nullable() }),
  permission: 'messages:deliver',
  effect: 'read',
  async handler(ctx, { domainId }) {
    const row = await queries.messages.studioDomain(ctx.tx);
    if (row?.id !== domainId) throw new CommandError('not_found', 'domain');
    return { ...asDomain(row), providerId: row.providerId };
  },
});

export const messageRecordDomain = defineCommand({
  name: 'message.record-domain',
  summary: 'Keep what the email provider answered about the studio’s sending domain.',
  input: z.strictObject({
    domainId: z.uuid(),
    providerId: z.string().min(1).max(200),
    status: z.enum(['pending', 'verified', 'failed']),
    records: z
      .array(
        z.strictObject({
          type: z.string().max(20),
          name: z.string().max(300),
          value: z.string().max(2000),
          status: z.string().max(40),
        }),
      )
      .max(20),
  }),
  output: z.strictObject({ status: z.enum(['pending', 'verified', 'failed']) }),
  permission: 'messages:deliver',
  effect: 'write',
  async handler(ctx, { domainId, providerId, status, records }) {
    const row = await queries.messages.studioDomain(ctx.tx);
    if (row?.id !== domainId) throw new CommandError('not_found', 'domain');
    await queries.messages.updateDomain(ctx.tx, domainId, {
      providerId,
      status,
      records,
      checkedAt: ctx.now,
      verifiedAt: status === 'verified' ? (row.verifiedAt ?? ctx.now) : null,
    });
    ctx.entity('sending-domain', domainId);
    return { status };
  },
});
