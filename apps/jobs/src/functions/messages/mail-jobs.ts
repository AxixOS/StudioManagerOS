import { commands, parseEvent } from '@studio/core';
import {
  hashMailToken,
  replyAddress,
  replyTokenFor,
  unsubscribeTokenFor,
} from '@studio/core/messages';
import { siteOrigin } from '@studio/core/site';
import { renderStudioMessage } from '@studio/email';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';
import { addDomain, checkDomain, domainStatus } from './resend-calls.ts';

/**
 * Studio email in the jobs app (ADR 0059). A booking or an enquiry enrolls
 * whoever it names; each planned send waits until it is due, then is sent
 * first and recorded after, under a key the transport sends once, with a reply
 * address that files the answer in the client's thread. A sweep every five
 * minutes is the net under the waiting jobs. Automations claim their runs and
 * add their tasks through the same command a person uses.
 */
type Deps = Pick<Container, 'kernel' | 'env' | 'transport' | 'sender'>;

/** The address the unsubscribe page has on the studio's site. */
export const unsubscribePath = (token: string): string => `/_portal/unsubscribe/${token}`;

export async function deliverSend(
  c: Deps,
  studioId: string,
  sendId: string,
): Promise<{ outcome: string } | { early: string }> {
  const jobs = asJobs(studioId);
  const prepared = await runAsJobs(c.kernel.run(commands.sequence.prepare, { sendId }, jobs));
  if (prepared.status === 'early') return { early: prepared.dueAt };
  if (prepared.status === 'settled') return { outcome: prepared.outcome };

  const replyToken =
    prepared.clientId === null || c.env.INBOUND_DOMAIN === undefined
      ? null
      : replyTokenFor(c.env.AUTH_SECRET, studioId, prepared.clientId);
  const unsubscribeToken =
    prepared.kind === 'marketing' ? unsubscribeTokenFor(c.env.AUTH_SECRET, sendId) : null;
  const unsubscribeUrl =
    unsubscribeToken === null || prepared.studioHost === null
      ? null
      : `${siteOrigin(c.env.APP_URL, prepared.studioHost)}${unsubscribePath(unsubscribeToken)}`;
  const from = {
    name: prepared.studioName,
    address: prepared.fromDomain === null ? c.sender.address : `hello@${prepared.fromDomain}`,
  };
  const rendered = await renderStudioMessage({
    locale: prepared.locale,
    studioName: prepared.studioName,
    subject: prepared.subject,
    paragraphs: prepared.paragraphs,
    unsubscribeUrl,
  });
  await c.transport.send({
    template: `sequence-${prepared.kind}`,
    studioId,
    to: prepared.to,
    from,
    ...rendered,
    ...(replyToken === null || c.env.INBOUND_DOMAIN === undefined
      ? {}
      : { replyTo: replyAddress(replyToken, c.env.INBOUND_DOMAIN) }),
    ...(unsubscribeUrl === null
      ? {}
      : {
          headers: {
            'List-Unsubscribe': `<${unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        }),
    // One send under one approval: a retried job sends nothing twice.
    idempotencyKey: `sequence-send:${sendId}:${prepared.approvalId}`,
  });
  await runAsJobs(
    c.kernel.run(
      commands.sequence.settle,
      {
        sendId,
        unsubscribeTokenHash: unsubscribeToken === null ? null : hashMailToken(unsubscribeToken),
        replyTokenHash: replyToken === null ? null : hashMailToken(replyToken),
        from: `${from.name} <${from.address}>`,
        to: prepared.to,
        subject: prepared.subject,
        text: prepared.paragraphs.join('\n\n'),
      },
      jobs,
    ),
  );
  return { outcome: 'sent' };
}

/** A booking or an enquiry: enroll whoever it names in every switched-on sequence for it. */
export const sequenceEnroll = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'sequence.enroll',
      name: 'Enroll a booking or an enquiry in its sequences',
      triggers: [{ event: 'booking/confirmed' }, { event: 'lead/received' }],
      retries: 3,
      idempotency: 'event.data.studioId + "-" + event.id',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event }) => {
      const studioId = (event.data as { studioId: string }).studioId;
      const input =
        event.name === 'booking/confirmed'
          ? {
              trigger: 'booking-confirmed' as const,
              appointmentId: parseEvent('booking/confirmed', event.data).appointmentId,
            }
          : {
              trigger: 'enquiry-received' as const,
              leadId: parseEvent('lead/received', event.data).leadId,
            };
      return runAsJobs(c.kernel.run(commands.sequence.enroll, input, asJobs(studioId)));
    },
  );

/** A planned send: wait until it is due, then deliver it. */
export const sequenceDeliver = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'sequence.deliver',
      name: 'Send a step of a sequence when it is due',
      triggers: [{ event: 'sequence/send.planned' }],
      retries: 4,
      idempotency: 'event.data.sendId',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event, step }) => {
      const { studioId, sendId } = parseEvent('sequence/send.planned', event.data);
      const first = await step.run('send it if it is due', () => deliverSend(c, studioId, sendId));
      if (!('early' in first)) return first;
      await step.sleepUntil('wait until it is due', new Date(first.early));
      return step.run('send it', () => deliverSend(c, studioId, sendId));
    },
  );

/** The net under the waiting jobs: every send that is due and not settled, every five minutes. */
export async function sweepSends(
  c: Deps & Pick<Container, 'db'>,
  now: Date = new Date(),
): Promise<{ delivered: number; failed: number }> {
  const totals = { delivered: 0, failed: 0 };
  for (const studioId of await c.db.sequenceSendsDueScopes(now)) {
    try {
      const { sendIds } = await runAsJobs(
        c.kernel.run(commands.sequence.due, {}, asJobs(studioId)),
      );
      for (const sendId of sendIds) {
        await deliverSend(c, studioId, sendId);
        totals.delivered += 1;
      }
    } catch {
      // One studio's trouble does not hold up the others; the next sweep tries again.
      totals.failed += 1;
    }
  }
  return totals;
}

export const sequenceSweep = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'sequence.sweep',
      name: 'Send the steps of sequences that are due',
      triggers: [{ cron: '*/5 * * * *' }],
      retries: 2,
      concurrency: { limit: 1 },
    },
    async () => sweepSends(c),
  );

/** Runs the automations of one trigger: claim each run once, add its task as a person would. */
export async function runAutomations(
  c: Pick<Container, 'kernel'>,
  studioId: string,
  input:
    | { trigger: 'booking-confirmed'; appointmentId: string }
    | { trigger: 'enquiry-received'; leadId: string }
    | { trigger: 'contract-executed'; contractId: string },
): Promise<{ added: number }> {
  const jobs = asJobs(studioId);
  const { runs } = await runAsJobs(c.kernel.run(commands.automation.claim, input, jobs));
  let added = 0;
  for (const run of runs) {
    if (run.taskId !== null) continue;
    const { id } = await runAsJobs(
      c.kernel.run(
        commands.task.add,
        {
          title: run.task.title,
          dueOn: run.task.dueOn,
          assigneeId: run.task.assigneeId,
          clientId: run.task.clientId,
          automationId: run.automationId,
        },
        jobs,
      ),
    );
    await runAsJobs(
      c.kernel.run(commands.automation.keepTask, { runId: run.runId, taskId: id }, jobs),
    );
    added += 1;
  }
  return { added };
}

export const automationRun = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'automation.run',
      name: 'Run the automations of what happened',
      triggers: [
        { event: 'booking/confirmed' },
        { event: 'lead/received' },
        { event: 'contract/executed' },
      ],
      retries: 3,
      idempotency: 'event.data.studioId + "-" + event.id',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event }) => {
      const studioId = (event.data as { studioId: string }).studioId;
      if (event.name === 'booking/confirmed') {
        const { appointmentId } = parseEvent('booking/confirmed', event.data);
        return runAutomations(c, studioId, { trigger: 'booking-confirmed', appointmentId });
      }
      if (event.name === 'lead/received') {
        const { leadId } = parseEvent('lead/received', event.data);
        return runAutomations(c, studioId, { trigger: 'enquiry-received', leadId });
      }
      const { contractId } = parseEvent('contract/executed', event.data);
      return runAutomations(c, studioId, { trigger: 'contract-executed', contractId });
    },
  );

/** A studio added or rechecks its sending domain: ask the email provider and keep its answer. */
export async function checkSendingDomain(
  c: Pick<Container, 'kernel' | 'mailProvider'>,
  studioId: string,
  domainId: string,
): Promise<{ status: string }> {
  if (c.mailProvider === null) return { status: 'no-provider' };
  const jobs = asJobs(studioId);
  const domain = await runAsJobs(c.kernel.run(commands.message.domainJob, { domainId }, jobs));
  const answer =
    domain.providerId === null
      ? await addDomain(c.mailProvider, domain.domain)
      : await checkDomain(c.mailProvider, domain.providerId);
  const recorded = await runAsJobs(
    c.kernel.run(
      commands.message.recordDomain,
      {
        domainId,
        providerId: answer.id,
        status: domainStatus(answer.status),
        records: answer.records.map((record) => ({
          type: record.type,
          name: record.name,
          value: record.value,
          status: record.status,
        })),
      },
      jobs,
    ),
  );
  return { status: recorded.status };
}

export const mailDomainCheck = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'mail.domain.check',
      name: 'Ask the email provider about a studio’s sending domain',
      triggers: [{ event: 'mail/domain.requested' }],
      retries: 3,
      idempotency: 'event.data.domainId + "-" + event.id',
      concurrency: [{ key: 'event.data.studioId', limit: 1 }],
    },
    async ({ event }) => {
      const { studioId, domainId } = parseEvent('mail/domain.requested', event.data);
      return checkSendingDomain(c, studioId, domainId);
    },
  );
