import { describe, expect, it } from 'vitest';
import {
  dueAt,
  plannedSends,
  stepFitsTrigger,
  stepsSchema,
  type SequenceStep,
} from './sequences.ts';
import { fieldsNamed, fillTemplate, paragraphsOf } from './templates.ts';
import {
  hashMailToken,
  MAIL_TOKEN,
  readInboundAddress,
  replyAddress,
  replyTokenFor,
  signInbound,
  unsubscribeTokenFor,
  verifyInboundSignature,
} from './tokens.ts';

const SECRET = 'only-for-these-tests-0123456789abcdef';
const STUDIO = '01890000-0000-7000-8000-00000000000a';
const CLIENT = '01890000-0000-7000-8000-00000000000b';
const TEMPLATE = '01890000-0000-7000-8000-00000000000c';

describe('an email template', () => {
  it('is paragraphs, and names its fields', () => {
    expect(
      paragraphsOf('Hello [Client First Name],\r\n\r\n\r\nSee you on\n[Session Date].  \n'),
    ).toEqual(['Hello [Client First Name],', 'See you on\n[Session Date].']);
    expect(fieldsNamed(['Hi [Client Name]', 'On [Session Date] at [Place]'])).toEqual({
      known: ['client-name', 'session-date'],
      unknown: ['Place'],
    });
  });

  it('is filled in one pass, or names the fields that keep it from going out', () => {
    const template = {
      subject: 'Your [Session Type] session',
      body: 'Hello [Client First Name],\n\nSee you.',
    };
    expect(
      fillTemplate(template, { 'session-type': 'Portrait', 'client-first-name': '[Studio Name]' }),
    ).toEqual({
      subject: 'Your Portrait session',
      paragraphs: ['Hello [Studio Name],', 'See you.'],
    });
    expect(fillTemplate(template, { 'session-type': ' ' })).toEqual({
      missing: ['session-type', 'client-first-name'],
    });
    expect(fillTemplate({ subject: 'Hi', body: '[Nickname]' }, {})).toEqual({
      missing: ['Nickname'],
    });
  });
});

describe("a sequence's steps", () => {
  const step = (over: Partial<SequenceStep>): SequenceStep => ({
    key: 'stepkey1',
    templateId: TEMPLATE,
    amount: 1,
    unit: 'days',
    anchor: 'after-trigger',
    ...over,
  });
  const triggeredAt = new Date('2026-11-24T10:00:00Z');
  const sessionStartsAt = new Date('2026-12-02T09:00:00Z');

  it('fall due after the trigger, or before or after the session', () => {
    expect(dueAt(step({ amount: 1, unit: 'minutes' }), { triggeredAt, sessionStartsAt })).toEqual(
      new Date('2026-11-24T10:01:00Z'),
    );
    expect(
      dueAt(step({ amount: 2, unit: 'days', anchor: 'before-session' }), {
        triggeredAt,
        sessionStartsAt,
      }),
    ).toEqual(new Date('2026-11-30T09:00:00Z'));
    expect(
      dueAt(step({ amount: 3, unit: 'hours', anchor: 'after-session' }), {
        triggeredAt,
        sessionStartsAt,
      }),
    ).toEqual(new Date('2026-12-02T12:00:00Z'));
    expect(
      dueAt(step({ anchor: 'before-session' }), { triggeredAt, sessionStartsAt: null }),
    ).toBeNull();
  });

  it('plan a send per step in the order they fall due, skipping what is already past', () => {
    const steps = [
      step({ key: 'later001', amount: 7, unit: 'days', anchor: 'after-session' }),
      step({ key: 'first001', amount: 0, unit: 'minutes' }),
      step({ key: 'past0001', amount: 10, unit: 'days', anchor: 'before-session' }),
    ];
    expect(
      plannedSends(steps, { triggeredAt, sessionStartsAt }, triggeredAt).map(
        (send) => send.stepKey,
      ),
    ).toEqual(['first001', 'later001']);
  });

  it('anchor to a session only where the trigger has one, and keep each key once', () => {
    expect(stepFitsTrigger(step({ anchor: 'before-session' }), 'enquiry-received')).toBe(false);
    expect(stepFitsTrigger(step({ anchor: 'before-session' }), 'booking-confirmed')).toBe(true);
    expect(stepsSchema.safeParse([step({}), step({})]).success).toBe(false);
    expect(stepsSchema.safeParse([]).success).toBe(false);
  });
});

describe('the tokens of studio email', () => {
  it('are the same for a retried email, differ by studio, client and send, and keep only a hash', () => {
    const reply = replyTokenFor(SECRET, STUDIO, CLIENT);
    expect(reply).toMatch(MAIL_TOKEN);
    expect(replyTokenFor(SECRET, STUDIO, CLIENT)).toBe(reply);
    expect(replyTokenFor(SECRET, STUDIO, TEMPLATE)).not.toBe(reply);
    expect(unsubscribeTokenFor(SECRET, CLIENT)).not.toBe(reply);
    expect(hashMailToken(reply)).not.toContain(reply);
  });

  it('read an inbound address: a reply token, a studio, or nothing of ours', () => {
    const token = replyTokenFor(SECRET, STUDIO, CLIENT);
    expect(
      readInboundAddress(replyAddress(token, 'inbound.localhost'), 'inbound.localhost'),
    ).toEqual({
      kind: 'reply',
      token,
    });
    expect(
      readInboundAddress('Harbour <harbour-light@Inbound.Localhost>', 'inbound.localhost'),
    ).toEqual({
      kind: 'studio',
      slug: 'harbour-light',
    });
    expect(readInboundAddress('someone@example.org', 'inbound.localhost')).toBeNull();
    expect(readInboundAddress('reply+short@inbound.localhost', 'inbound.localhost')).toBeNull();
  });
});

describe('the inbound webhook’s signature', () => {
  const secret = `whsec_${Buffer.from('only-for-these-tests').toString('base64')}`;
  const body = JSON.stringify({ type: 'email.received' });
  const now = new Date('2026-11-24T10:00:00Z');
  const timestamp = Math.floor(now.getTime() / 1000);

  it('is the provider’s, over the id, the time and the raw body, within five minutes', () => {
    const signature = signInbound(secret, 'msg_1', timestamp, body);
    const headers = { id: 'msg_1', timestamp: String(timestamp), signature };
    expect(verifyInboundSignature(secret, headers, body, now)).toBe(true);
    expect(
      verifyInboundSignature(secret, { ...headers, signature: `v1,abc ${signature}` }, body, now),
    ).toBe(true);
    expect(verifyInboundSignature(secret, headers, `${body} `, now)).toBe(false);
    expect(verifyInboundSignature(secret, { ...headers, id: 'msg_2' }, body, now)).toBe(false);
    expect(
      verifyInboundSignature(secret, headers, body, new Date(now.getTime() + 6 * 60_000)),
    ).toBe(false);
    expect(verifyInboundSignature('whsec_b3RoZXI=', headers, body, now)).toBe(false);
    expect(verifyInboundSignature(secret, { ...headers, signature: null }, body, now)).toBe(false);
  });
});
