/**
 * Studio email in the jobs app (ADR 0059): a due send goes out with a reply
 * address and, when it is marketing, the unsubscribe headers, then is
 * recorded; a send that was settled sends nothing; the inbound webhook files
 * only what its signature covers; an automation adds its task once; a domain
 * is added at the email provider and checked again.
 */
import { createServer, type Server } from 'node:http';
import { commands } from '@studio/core';
import type { Kernel } from '@studio/core/kernel';
import { signInbound } from '@studio/core/messages';
import type { Env } from '@studio/config/env';
import type { EmailMessage, EmailTransport } from '@studio/email';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createResendStandIn } from '../local/fixtures/resend.ts';
import { receiveInbound } from '../src/functions/messages/inbound.ts';
import {
  checkSendingDomain,
  deliverSend,
  runAutomations,
} from '../src/functions/messages/mail-jobs.ts';

const STUDIO = '01890000-0000-7000-8000-00000000000a';
const SEND = '01890000-0000-7000-8000-00000000000b';
const CLIENT = '01890000-0000-7000-8000-00000000000c';
const APPROVAL = '01890000-0000-7000-8000-00000000000d';
const SECRET = `whsec_${Buffer.from('only-for-these-tests').toString('base64')}`;
const env = {
  AUTH_SECRET: 'only-for-these-tests-0123456789abcdef',
  APP_URL: 'http://localhost:3000',
  INBOUND_DOMAIN: 'inbound.localhost',
  INBOUND_WEBHOOK_SECRET: SECRET,
} as Env;
const sender = { name: 'StudioManagerOS', address: 'no-reply@example.org' };

function kernelOf(answers: Map<unknown, (input: unknown) => unknown>) {
  const calls: { command: unknown; input: unknown }[] = [];
  const kernel = {
    run(command: unknown, input: unknown) {
      calls.push({ command, input });
      const answer = answers.get(command);
      if (answer === undefined) throw new Error('A command this job does not call.');
      return Promise.resolve({ status: 'done', output: answer(input) });
    },
  } as unknown as Kernel;
  return { kernel, calls };
}

function mailbox() {
  const sent: EmailMessage[] = [];
  const transport = {
    kind: 'mailpit',
    send(message: EmailMessage) {
      sent.push(message);
      return Promise.resolve({ id: 'm' });
    },
  } as unknown as EmailTransport;
  return { transport, sent };
}

const prepared = (kind: 'service' | 'marketing') => ({
  status: 'deliver',
  sendId: SEND,
  approvalId: APPROVAL,
  kind,
  locale: 'en',
  to: 'eva@example.org',
  clientId: CLIENT,
  studioName: 'Harbour Light Studio (demo)',
  studioHost: 'harbour-light.localhost',
  fromDomain: null,
  subject: 'See you soon',
  paragraphs: ['Hello Eva,', 'See you on 2 December 2026.'],
});

describe('a due send', () => {
  it('goes out once, with a reply address, and is recorded with what was sent', async () => {
    const { kernel, calls } = kernelOf(
      new Map<unknown, (input: unknown) => unknown>([
        [commands.sequence.prepare, () => prepared('service')],
        [commands.sequence.settle, () => ({ settled: true })],
      ]),
    );
    const { transport, sent } = mailbox();
    expect(await deliverSend({ kernel, env, transport, sender }, STUDIO, SEND)).toEqual({
      outcome: 'sent',
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: 'eva@example.org',
      from: { name: 'Harbour Light Studio (demo)', address: 'no-reply@example.org' },
      subject: 'See you soon',
      idempotencyKey: `sequence-send:${SEND}:${APPROVAL}`,
    });
    expect(sent[0]?.replyTo).toMatch(/^reply\+[a-z0-9]{26}@inbound\.localhost$/);
    expect(sent[0]?.headers).toBeUndefined();
    const settled = calls.find((call) => call.command === commands.sequence.settle)?.input as {
      unsubscribeTokenHash: string | null;
      replyTokenHash: string | null;
      text: string;
    };
    expect(settled.unsubscribeTokenHash).toBeNull();
    expect(settled.replyTokenHash).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(settled.text).toBe('Hello Eva,\n\nSee you on 2 December 2026.');
  });

  it('as marketing, carries the one-click unsubscribe link and headers', async () => {
    const { kernel } = kernelOf(
      new Map<unknown, (input: unknown) => unknown>([
        [commands.sequence.prepare, () => prepared('marketing')],
        [commands.sequence.settle, () => ({ settled: true })],
      ]),
    );
    const { transport, sent } = mailbox();
    await deliverSend({ kernel, env, transport, sender }, STUDIO, SEND);
    const link = /http:\/\/harbour-light\.localhost:3000\/_portal\/unsubscribe\/[a-z0-9]{26}/.exec(
      sent[0]?.text ?? '',
    )?.[0];
    expect(link).toBeDefined();
    expect(sent[0]?.headers).toEqual({
      'List-Unsubscribe': `<${link ?? ''}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  it('that is early or was settled sends nothing', async () => {
    for (const answer of [
      { status: 'early', dueAt: '2026-12-01T09:00:00.000Z' },
      { status: 'settled', outcome: 'unsubscribed' },
    ]) {
      const { kernel } = kernelOf(new Map([[commands.sequence.prepare, () => answer]]));
      const { transport, sent } = mailbox();
      await deliverSend({ kernel, env, transport, sender }, STUDIO, SEND);
      expect(sent).toEqual([]);
    }
  });
});

describe('the inbound webhook', () => {
  const now = new Date('2026-11-24T10:00:00Z');
  const body = JSON.stringify({
    type: 'email.received',
    data: {
      email_id: 'email_1',
      from: 'Eva Huber <eva@example.org>',
      to: [`reply+${'a'.repeat(26)}@inbound.localhost`],
      subject: 'Re: See you soon',
      text: 'Can we bring the dog?',
    },
  });
  const signed = (raw: string) => ({
    id: 'msg_1',
    timestamp: String(Math.floor(now.getTime() / 1000)),
    signature: signInbound(SECRET, 'msg_1', Math.floor(now.getTime() / 1000), raw),
  });
  const db = { studioForInbound: () => Promise.resolve(STUDIO) } as unknown as Parameters<
    typeof receiveInbound
  >[0]['db'];

  it('files only what its signature covers, in the studio its reply token names', async () => {
    const { kernel, calls } = kernelOf(
      new Map([[commands.message.receive, () => ({ filed: 'client' })]]),
    );
    expect(
      await receiveInbound(
        { kernel, db, env },
        body,
        { ...signed(body), signature: 'v1,forged' },
        now,
      ),
    ).toEqual({
      status: 401,
      body: { received: false },
    });
    expect(calls).toEqual([]);
    expect(await receiveInbound({ kernel, db, env }, body, signed(body), now)).toEqual({
      status: 200,
      body: { received: true, filed: 'client' },
    });
    expect(calls[0]?.input).toMatchObject({
      providerId: 'email_1',
      text: 'Can we bring the dog?',
      replyTokenHash: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) as unknown,
    });
  });

  it('acknowledges another kind of event, or mail to nobody we know, and keeps nothing', async () => {
    const { kernel, calls } = kernelOf(new Map());
    const other = JSON.stringify({ type: 'email.bounced', data: {} });
    expect((await receiveInbound({ kernel, db, env }, other, signed(other), now)).status).toBe(202);
    const stranger = body.replace(
      `reply+${'a'.repeat(26)}@inbound.localhost`,
      'someone@example.org',
    );
    expect(
      (await receiveInbound({ kernel, db, env }, stranger, signed(stranger), now)).status,
    ).toBe(202);
    expect(calls).toEqual([]);
  });
});

describe('an automation', () => {
  it('adds the task of each run that has none, through the command a person uses', async () => {
    const { kernel, calls } = kernelOf(
      new Map<unknown, (input: unknown) => unknown>([
        [
          commands.automation.claim,
          () => ({
            runs: [
              {
                runId: '01890000-0000-7000-8000-000000000001',
                automationId: '01890000-0000-7000-8000-000000000002',
                taskId: null,
                task: {
                  title: 'Call back',
                  dueOn: '2026-11-25',
                  assigneeId: null,
                  clientId: CLIENT,
                },
              },
              {
                runId: '01890000-0000-7000-8000-000000000003',
                automationId: '01890000-0000-7000-8000-000000000004',
                taskId: '01890000-0000-7000-8000-000000000005',
                task: {
                  title: 'Done before',
                  dueOn: '2026-11-25',
                  assigneeId: null,
                  clientId: CLIENT,
                },
              },
            ],
          }),
        ],
        [commands.task.add, () => ({ id: '01890000-0000-7000-8000-000000000006' })],
        [commands.automation.keepTask, () => ({ kept: true })],
      ]),
    );
    expect(
      await runAutomations({ kernel }, STUDIO, {
        trigger: 'enquiry-received',
        leadId: '01890000-0000-7000-8000-000000000007',
      }),
    ).toEqual({ added: 1 });
    expect(calls.filter((call) => call.command === commands.task.add)).toHaveLength(1);
  });
});

describe('a sending domain', () => {
  let server: Server;
  let baseUrl = '';
  beforeAll(async () => {
    const standIn = createResendStandIn();
    server = createServer((request, response) => {
      standIn.answer(request, response);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    baseUrl = `http://127.0.0.1:${String(typeof address === 'object' && address !== null ? address.port : 0)}`;
  });
  afterAll(() => {
    server.close();
  });

  it('is added at the provider with its records, then verified when checked again', async () => {
    let providerId: string | null = null;
    const recorded: { status: string; records: unknown[] }[] = [];
    const { kernel } = kernelOf(
      new Map<unknown, (input: unknown) => unknown>([
        [
          commands.message.domainJob,
          () => ({
            id: 'd',
            domain: 'studio.example',
            status: 'requested',
            records: [],
            checkedAt: null,
            providerId,
          }),
        ],
        [
          commands.message.recordDomain,
          (input) => {
            const kept = input as { providerId: string; status: string; records: unknown[] };
            providerId = kept.providerId;
            recorded.push(kept);
            return { status: kept.status };
          },
        ],
      ]),
    );
    const mailProvider = {
      baseUrl,
      apiKey: 're_local',
      fetch: (url: string, init: RequestInit) => fetch(url, init),
    };
    const domainId = '01890000-0000-7000-8000-000000000008';
    expect(await checkSendingDomain({ kernel, mailProvider }, STUDIO, domainId)).toEqual({
      status: 'pending',
    });
    expect(recorded[0]?.records).toHaveLength(3);
    expect(await checkSendingDomain({ kernel, mailProvider }, STUDIO, domainId)).toEqual({
      status: 'verified',
    });
    expect(await checkSendingDomain({ kernel, mailProvider: null }, STUDIO, domainId)).toEqual({
      status: 'no-provider',
    });
  });
});
