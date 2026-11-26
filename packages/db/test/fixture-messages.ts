/**
 * The email, task and automation rows of a fixture studio (ADR 0059): a
 * template, an enabled sequence with an enrollment whose one send is due and
 * not settled, a reply address, a received email in the client's thread, a
 * sending domain, an automation with its run and the task it added.
 */
import { queries, type StudioTx } from '../src/index.ts';

export async function fixtureMessages(
  tx: StudioTx,
  f: { studioId: string; slug: string; clientId: string; ownerId: string; now: Date },
): Promise<void> {
  const template = await queries.messages.insertTemplate(tx, {
    studioId: f.studioId,
    name: `Fixture template of ${f.slug}`,
    locale: 'en',
    kind: 'service',
    subject: 'See you soon',
    body: 'Hello [Client First Name],\n\nSee you soon.',
  });
  const sequence = await queries.messages.insertSequence(tx, {
    studioId: f.studioId,
    name: `Fixture sequence of ${f.slug}`,
    trigger: 'booking-confirmed',
    steps: [
      {
        key: 'fixture1',
        templateId: template.id,
        amount: 1,
        unit: 'days',
        anchor: 'after-trigger',
      },
    ],
    enabledApprovalId: f.ownerId,
    enabledAt: f.now,
  });
  const enrollment = await queries.messages.insertEnrollment(tx, {
    studioId: f.studioId,
    sequenceId: sequence.id,
    clientId: f.clientId,
    triggerKey: `fixture:${f.slug}`,
    triggeredAt: f.now,
  });
  if (enrollment === undefined) throw new Error('The fixture enrollment was not made.');
  await queries.messages.insertSends(tx, [
    {
      studioId: f.studioId,
      enrollmentId: enrollment.id,
      stepKey: 'fixture1',
      templateId: template.id,
      dueAt: new Date(f.now.getTime() - 60_000),
    },
  ]);
  const [settled] = await queries.messages.insertSends(tx, [
    {
      studioId: f.studioId,
      enrollmentId: enrollment.id,
      stepKey: 'fixture2',
      templateId: template.id,
      dueAt: new Date(f.now.getTime() - 120_000),
    },
  ]);
  if (settled !== undefined) await queries.messages.settleSend(tx, settled.id, 'sent', f.now);
  await queries.messages.keepMailAddress(tx, {
    studioId: f.studioId,
    clientId: f.clientId,
    tokenHash: `fixture-mail-token-${f.slug}`,
  });
  await queries.messages.insertMessage(tx, {
    studioId: f.studioId,
    clientId: f.clientId,
    direction: 'in',
    fromAddress: `client@${f.slug}.example`,
    toAddress: `${f.slug}@inbound.localhost`,
    subject: 'A question',
    text: 'Can we bring the dog?',
    providerId: `fixture-${f.slug}`,
    at: f.now,
  });
  await queries.messages.insertDomain(tx, {
    studioId: f.studioId,
    domain: `${f.slug}.example`,
    status: 'pending',
  });
  const automation = await queries.tasks.insertAutomation(tx, {
    studioId: f.studioId,
    name: `Fixture automation of ${f.slug}`,
    trigger: 'enquiry-received',
    action: { kind: 'add-task', title: 'Call back', dueInDays: 1, assigneeId: null },
  });
  const run = await queries.tasks.claimRun(tx, {
    studioId: f.studioId,
    automationId: automation.id,
    triggerKey: `fixture:${f.slug}`,
  });
  const task = await queries.tasks.insertTask(tx, {
    studioId: f.studioId,
    title: 'Call back',
    clientId: f.clientId,
    automationId: automation.id,
    createdByType: 'system',
    createdById: 'jobs',
  });
  if (run !== undefined) await queries.tasks.keepRunTask(tx, run, task.id);
  await queries.exports.insertExport(tx, {
    studioId: f.studioId,
    requestedBy: f.ownerId,
    approvalId: f.ownerId,
  });
}
