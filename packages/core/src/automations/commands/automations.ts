/**
 * Automations (ADR 0059): a trigger and one action, adding a task. The jobs
 * app runs a rule only for its own trigger (the old system ran every rule on
 * every booking), claims each run once, and adds the task through the same
 * command a person uses.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';

export const AUTOMATION_TRIGGERS = [
  'booking-confirmed',
  'enquiry-received',
  'contract-executed',
] as const;

const actionSchema = z.strictObject({
  kind: z.literal('add-task'),
  title: z.string().trim().min(1).max(200),
  dueInDays: z.int().min(0).max(365),
  assigneeId: z.uuid().nullable(),
});

const automationSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  trigger: z.enum(AUTOMATION_TRIGGERS),
  action: actionSchema,
  enabled: z.boolean(),
});

const asAutomation = (row: queries.tasks.Automation): z.input<typeof automationSchema> => ({
  id: row.id,
  name: row.name,
  trigger: row.trigger,
  action: row.action,
  enabled: row.enabled === 'on',
});

export const automationList = defineCommand({
  name: 'automation.list',
  summary: "List the studio's automations.",
  input: z.strictObject({}),
  output: z.strictObject({ automations: z.array(automationSchema) }),
  permission: 'tasks:read',
  effect: 'read',
  async handler(ctx) {
    return { automations: (await queries.tasks.listAutomations(ctx.tx)).map(asAutomation) };
  },
});

export const automationSave = defineCommand({
  name: 'automation.save',
  summary: 'Write an automation: when something happens, add a task.',
  input: z.strictObject({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(160),
    trigger: z.enum(AUTOMATION_TRIGGERS),
    action: actionSchema,
  }),
  output: z.strictObject({ id: z.uuid() }),
  permission: 'automations:edit',
  effect: 'write',
  async handler(ctx, { id, name, trigger, action }) {
    if (
      action.assigneeId !== null &&
      (await queries.members.findMemberByUser(ctx.tx, action.assigneeId)) === undefined
    ) {
      throw new CommandError('invalid_input', 'assignee');
    }
    if (id === undefined) {
      const row = await queries.tasks.insertAutomation(ctx.tx, {
        studioId: ctx.studioId,
        name,
        trigger,
        action,
      });
      ctx.entity('automation', row.id);
      return { id: row.id };
    }
    if ((await queries.tasks.findAutomation(ctx.tx, id)) === undefined) {
      throw new CommandError('not_found', 'automation');
    }
    await queries.tasks.updateAutomation(ctx.tx, id, { name, trigger, action }, ctx.now);
    ctx.entity('automation', id);
    return { id };
  },
});

export const automationSwitch = defineCommand({
  name: 'automation.switch',
  summary: 'Switch an automation on or off.',
  input: z.strictObject({ id: z.uuid(), enabled: z.boolean() }),
  output: z.strictObject({ enabled: z.boolean() }),
  permission: 'automations:edit',
  effect: 'write',
  async handler(ctx, { id, enabled }) {
    if ((await queries.tasks.findAutomation(ctx.tx, id)) === undefined) {
      throw new CommandError('not_found', 'automation');
    }
    await queries.tasks.updateAutomation(ctx.tx, id, { enabled: enabled ? 'on' : 'off' }, ctx.now);
    ctx.entity('automation', id);
    return { enabled };
  },
});

const triggerInput = z.discriminatedUnion('trigger', [
  z.strictObject({ trigger: z.literal('booking-confirmed'), appointmentId: z.uuid() }),
  z.strictObject({ trigger: z.literal('enquiry-received'), leadId: z.uuid() }),
  z.strictObject({ trigger: z.literal('contract-executed'), contractId: z.uuid() }),
]);

export const automationClaim = defineCommand({
  name: 'automation.claim',
  summary:
    'Claim the runs of the switched-on automations of one trigger, once each, with the task each adds.',
  input: triggerInput,
  output: z.strictObject({
    runs: z.array(
      z.strictObject({
        runId: z.uuid(),
        automationId: z.uuid(),
        /** The task this run added already, if a first try got that far. */
        taskId: z.uuid().nullable(),
        task: z.strictObject({
          title: z.string(),
          dueOn: z.iso.date(),
          assigneeId: z.uuid().nullable(),
          clientId: z.uuid().nullable(),
        }),
      }),
    ),
  }),
  permission: 'tasks:automate',
  effect: 'write',
  async handler(ctx, input) {
    let triggerKey: string;
    let clientId: string | null;
    if (input.trigger === 'booking-confirmed') {
      triggerKey = `booking:${input.appointmentId}`;
      clientId =
        (await queries.booking.findAppointment(ctx.tx, input.appointmentId))?.clientId ?? null;
    } else if (input.trigger === 'enquiry-received') {
      triggerKey = `lead:${input.leadId}`;
      clientId = (await queries.leads.findLead(ctx.tx, input.leadId))?.clientId ?? null;
    } else {
      triggerKey = `contract:${input.contractId}`;
      clientId = (await queries.contracts.findContract(ctx.tx, input.contractId))?.clientId ?? null;
    }
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    const runs = [];
    // Only the rules of the trigger that happened: never every rule on every event.
    for (const automation of await queries.tasks.automationsFor(ctx.tx, input.trigger)) {
      const fresh = await queries.tasks.claimRun(ctx.tx, {
        studioId: ctx.studioId,
        automationId: automation.id,
        triggerKey,
      });
      const run =
        fresh === undefined
          ? await queries.tasks.runOf(ctx.tx, automation.id, triggerKey)
          : { id: fresh, taskId: null };
      if (run === undefined) continue;
      const due = new Date(ctx.now.getTime() + automation.action.dueInDays * 86_400_000);
      runs.push({
        runId: run.id,
        automationId: automation.id,
        taskId: run.taskId,
        task: {
          title: automation.action.title,
          dueOn: new Intl.DateTimeFormat('en-CA', {
            timeZone: studio?.timeZone ?? 'UTC',
          }).format(due),
          assigneeId: automation.action.assigneeId,
          clientId,
        },
      });
      ctx.entity('automation-run', run.id);
    }
    return { runs };
  },
});

export const automationKeepTask = defineCommand({
  name: 'automation.keep-task',
  summary: 'Keep which task an automation run added.',
  input: z.strictObject({ runId: z.uuid(), taskId: z.uuid() }),
  output: z.strictObject({ kept: z.literal(true) }),
  permission: 'tasks:automate',
  effect: 'write',
  async handler(ctx, { runId, taskId }) {
    await queries.tasks.keepRunTask(ctx.tx, runId, taskId);
    ctx.entity('automation-run', runId);
    return { kept: true as const };
  },
});
