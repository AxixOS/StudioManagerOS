/** The planting attempts of studio email, tasks and automations (ADR 0059): each must be refused by row-level security. */
import { schema, type Database } from '../src/index.ts';

const PLANTED = '01890000-0000-7000-8000-000000000001';

export const messagePlantings = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  email_templates: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.emailTemplates).values({
        studioId: B,
        name: 'planted',
        locale: 'en',
        kind: 'service',
        subject: 'planted',
        body: 'planted',
      }),
    ),
  sequences: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.sequences)
        .values({ studioId: B, name: 'planted', trigger: 'enquiry-received' }),
    ),
  sequence_enrollments: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.sequenceEnrollments).values({
        studioId: B,
        sequenceId: PLANTED,
        clientId: PLANTED,
        triggerKey: 'planted',
        triggeredAt: new Date(),
      }),
    ),
  sequence_sends: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.sequenceSends).values({
        studioId: B,
        enrollmentId: PLANTED,
        stepKey: 'planted1',
        templateId: PLANTED,
        dueAt: new Date(),
      }),
    ),
  mail_addresses: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.mailAddresses)
        .values({ studioId: B, clientId: PLANTED, tokenHash: 'planted' }),
    ),
  client_messages: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.clientMessages).values({
        studioId: B,
        direction: 'in',
        fromAddress: 'planted@atelier-nord.example',
        toAddress: 'planted@atelier-nord.example',
        subject: 'planted',
        text: 'planted',
        at: new Date(),
      }),
    ),
  sending_domains: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.sendingDomains)
        .values({ studioId: B, domain: 'planted.example', status: 'requested' }),
    ),
  tasks: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.tasks).values({
        studioId: B,
        title: 'planted',
        createdByType: 'user',
        createdById: PLANTED,
      }),
    ),
  automations: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.automations).values({
        studioId: B,
        name: 'planted',
        trigger: 'enquiry-received',
        action: { kind: 'add-task', title: 'planted', dueInDays: 1, assigneeId: null },
      }),
    ),
  data_exports: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.dataExports)
        .values({ studioId: B, requestedBy: PLANTED, approvalId: PLANTED }),
    ),
  automation_runs: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.automationRuns)
        .values({ studioId: B, automationId: PLANTED, triggerKey: 'planted' }),
    ),
});
