/**
 * A studio's sequences (ADR 0059). Switching one on is a proposal: its
 * approval is the standing approval every step is sent under. Changing the
 * steps of a switched-on sequence switches it off until it is approved again.
 */
import { randomBytes } from 'node:crypto';
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import {
  MAX_STEPS,
  SEQUENCE_TRIGGERS,
  SEND_OUTCOMES,
  STEP_ANCHORS,
  STEP_UNITS,
  stepFitsTrigger,
  stepKey,
  stepSchema,
  stepsSchema,
  type SequenceStep,
} from '../domain/sequences.ts';

const KEY_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const newStepKey = (): string =>
  Array.from(randomBytes(8), (byte) => KEY_ALPHABET[byte % KEY_ALPHABET.length]).join('');

const sequenceSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  trigger: z.enum(SEQUENCE_TRIGGERS),
  steps: z.array(stepSchema),
  enabled: z.boolean(),
  enabledAt: z.iso.datetime().nullable(),
});

const asSequence = (row: queries.messages.Sequence): z.input<typeof sequenceSchema> => ({
  id: row.id,
  name: row.name,
  trigger: row.trigger,
  steps: row.steps,
  enabled: row.enabledApprovalId !== null,
  enabledAt: row.enabledAt?.toISOString() ?? null,
});

export const sequenceList = defineCommand({
  name: 'sequence.list',
  summary: "List the studio's sequences and whether each is switched on.",
  input: z.strictObject({}),
  output: z.strictObject({ sequences: z.array(sequenceSchema) }),
  permission: 'messages:read',
  effect: 'read',
  async handler(ctx) {
    return { sequences: (await queries.messages.listSequences(ctx.tx)).map(asSequence) };
  },
});

export const sequenceView = defineCommand({
  name: 'sequence.view',
  summary: 'Read one sequence: its steps, and what it sent and plans to send.',
  input: z.strictObject({ id: z.uuid() }),
  output: sequenceSchema.extend({
    sends: z.array(
      z.strictObject({
        stepKey: z.string(),
        dueAt: z.iso.datetime(),
        outcome: z.enum(SEND_OUTCOMES).nullable(),
        settledAt: z.iso.datetime().nullable(),
        who: z.string(),
      }),
    ),
  }),
  permission: 'messages:read',
  effect: 'read',
  async handler(ctx, { id }) {
    const row = await queries.messages.findSequence(ctx.tx, id);
    if (row === undefined || row.archivedAt !== null)
      throw new CommandError('not_found', 'sequence');
    const sends = await queries.messages.sendsOfSequence(ctx.tx, id);
    const names = new Map<string, string>();
    for (const send of sends) {
      if (send.clientId !== null && !names.has(send.clientId)) {
        const client = await queries.clients.findClient(ctx.tx, send.clientId);
        names.set(send.clientId, `${client?.firstName ?? ''} ${client?.lastName ?? ''}`.trim());
      }
      if (send.leadId !== null && !names.has(send.leadId)) {
        const lead = await queries.leads.findLead(ctx.tx, send.leadId);
        names.set(send.leadId, lead?.name ?? '');
      }
    }
    ctx.entity('sequence', id);
    return {
      ...asSequence(row),
      sends: sends.map((send) => ({
        stepKey: send.stepKey,
        dueAt: send.dueAt.toISOString(),
        outcome: (send.outcome as (typeof SEND_OUTCOMES)[number] | null) ?? null,
        settledAt: send.settledAt?.toISOString() ?? null,
        who: names.get(send.clientId ?? send.leadId ?? '') ?? '',
      })),
    };
  },
});

const editedStep = z.strictObject({
  key: stepKey.optional(),
  templateId: z.uuid(),
  amount: z.int().min(0).max(1000),
  unit: z.enum(STEP_UNITS),
  anchor: z.enum(STEP_ANCHORS),
});

export const sequenceSave = defineCommand({
  name: 'sequence.save',
  summary:
    'Write a sequence: a new one, or a change to one the studio has. Changing the steps of one that is on switches it off.',
  input: z.strictObject({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(160),
    trigger: z.enum(SEQUENCE_TRIGGERS),
    steps: z.array(editedStep).min(1).max(MAX_STEPS),
  }),
  output: z.strictObject({ id: z.uuid(), enabled: z.boolean() }),
  permission: 'messages:edit',
  effect: 'write',
  async handler(ctx, { id, name, trigger, steps }) {
    const existing = id === undefined ? undefined : await queries.messages.lockSequence(ctx.tx, id);
    if (id !== undefined && (existing === undefined || existing.archivedAt !== null)) {
      throw new CommandError('not_found', 'sequence');
    }
    if (existing !== undefined && existing.trigger !== trigger) {
      throw new CommandError('conflict', 'trigger_fixed');
    }
    const known = new Set(existing?.steps.map((step) => step.key) ?? []);
    const keyed: SequenceStep[] = steps.map((step) => {
      if (step.key !== undefined && !known.has(step.key)) {
        throw new CommandError('invalid_input', 'step_key_unknown');
      }
      return { ...step, key: step.key ?? newStepKey() };
    });
    const parsed = stepsSchema.safeParse(keyed);
    if (!parsed.success) throw new CommandError('invalid_input', 'steps');
    for (const step of parsed.data) {
      if (!stepFitsTrigger(step, trigger))
        throw new CommandError('invalid_input', 'step_needs_session');
      const template = await queries.messages.findTemplate(ctx.tx, step.templateId);
      if (template === undefined) throw new CommandError('not_found', 'template');
    }
    if (existing === undefined) {
      const row = await queries.messages.insertSequence(ctx.tx, {
        studioId: ctx.studioId,
        name,
        trigger,
        steps: parsed.data,
      });
      ctx.entity('sequence', row.id);
      return { id: row.id, enabled: false };
    }
    const stepsChanged = JSON.stringify(existing.steps) !== JSON.stringify(parsed.data);
    const stillOn = existing.enabledApprovalId !== null && !stepsChanged;
    await queries.messages.updateSequence(
      ctx.tx,
      existing.id,
      {
        name,
        steps: parsed.data,
        ...(stepsChanged ? { enabledApprovalId: null, enabledAt: null } : {}),
      },
      ctx.now,
    );
    ctx.entity('sequence', existing.id);
    return { id: existing.id, enabled: stillOn };
  },
});

export const sequenceEnable = defineCommand({
  name: 'sequence.enable',
  summary:
    'Switch a sequence on: from now on every step goes out to everybody its trigger enrolls, under this one approval.',
  input: z.strictObject({ id: z.uuid() }),
  output: z.strictObject({ enabled: z.literal(true) }),
  permission: 'messages:send',
  effect: 'send',
  proposalTtlSeconds: 7 * 24 * 3600,
  async preview(ctx, { id }) {
    const row = await queries.messages.findSequence(ctx.tx, id);
    if (row === undefined) throw new CommandError('not_found', 'sequence');
    const templates = await Promise.all(
      row.steps.map((step) => queries.messages.findTemplate(ctx.tx, step.templateId)),
    );
    return {
      facts: [
        { key: 'sequence', value: row.name },
        { key: 'trigger', value: row.trigger },
        { key: 'steps', value: String(row.steps.length) },
        {
          key: 'marketing',
          value: String(templates.filter((template) => template?.kind === 'marketing').length),
        },
      ],
    };
  },
  async handler(ctx, { id }) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    const row = await queries.messages.lockSequence(ctx.tx, id);
    if (row === undefined || row.archivedAt !== null)
      throw new CommandError('not_found', 'sequence');
    await queries.messages.updateSequence(
      ctx.tx,
      id,
      { enabledApprovalId: ctx.approvalId, enabledAt: ctx.now },
      ctx.now,
    );
    ctx.entity('sequence', id);
    return { enabled: true as const };
  },
});

export const sequenceDisable = defineCommand({
  name: 'sequence.disable',
  summary: 'Switch a sequence off: nothing more of it goes out, and nobody new is enrolled.',
  input: z.strictObject({ id: z.uuid() }),
  output: z.strictObject({ enabled: z.literal(false) }),
  permission: 'messages:edit',
  effect: 'write',
  async handler(ctx, { id }) {
    const row = await queries.messages.lockSequence(ctx.tx, id);
    if (row === undefined) throw new CommandError('not_found', 'sequence');
    await queries.messages.updateSequence(
      ctx.tx,
      id,
      { enabledApprovalId: null, enabledAt: null },
      ctx.now,
    );
    ctx.entity('sequence', id);
    return { enabled: false as const };
  },
});
