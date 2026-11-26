/**
 * A contract before it is sent (ADR 0058): made from a template for one
 * client, written, and filled. Nothing here changes a contract once sent: the
 * database refuses it too.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, publicToken } from '../../kernel/index.ts';
import { FIELD_KEYS, MAX_TEMPLATE_CHARS, type FieldKey } from '../domain/merge.ts';
import { lockedContract } from './load.ts';

export const contractCreate = defineCommand({
  name: 'contract.create',
  summary: 'Start a contract for a client from one of the studio’s templates.',
  input: z.strictObject({
    clientId: z.uuid(),
    templateId: z.uuid(),
    /** The session the contract is about, where there is one: its date and kind fill fields. */
    appointmentId: z.uuid().nullable().default(null),
  }),
  output: z.strictObject({ id: z.uuid() }),
  permission: 'contracts:edit',
  effect: 'write',
  async handler(ctx, { clientId, templateId, appointmentId }) {
    const template = await queries.contracts.findTemplate(ctx.tx, templateId);
    if (template === undefined || template.archivedAt !== null) {
      throw new CommandError('not_found', 'template');
    }
    const client = await queries.clients.findClient(ctx.tx, clientId);
    if (client === undefined || client.deletedAt !== null) {
      throw new CommandError('not_found', 'client');
    }
    if (appointmentId !== null) {
      const appointment = await queries.booking.findAppointment(ctx.tx, appointmentId);
      if (appointment === undefined) throw new CommandError('not_found', 'appointment');
    }
    const row = await queries.contracts.insertContract(ctx.tx, {
      studioId: ctx.studioId,
      clientId,
      templateId,
      appointmentId,
      ref: publicToken(),
      title: template.name,
      locale: template.locale,
      body: template.body,
    });
    ctx.entity('contract', row.id);
    return { id: row.id };
  },
});

const typedSchema = z.partialRecord(z.enum(FIELD_KEYS), z.string().max(300)).transform((typed) => {
  // Kept only where something was typed: an empty field takes what the app knows again.
  const kept: Partial<Record<FieldKey, string>> = {};
  for (const [key, value] of Object.entries(typed) as [FieldKey, string][]) {
    const written = value.replace(/\s+/g, ' ').trim();
    if (written !== '' && key !== 'today') kept[key] = written;
  }
  return kept;
});

export const contractUpdate = defineCommand({
  name: 'contract.update',
  summary:
    'Write a contract that was not sent yet: its title, its text, its session and what fills its fields.',
  input: z.strictObject({
    id: z.uuid(),
    title: z.string().trim().min(1).max(160),
    body: z.string().max(MAX_TEMPLATE_CHARS),
    appointmentId: z.uuid().nullable(),
    values: typedSchema,
  }),
  output: z.strictObject({ saved: z.literal(true) }),
  permission: 'contracts:edit',
  effect: 'write',
  async handler(ctx, { id, title, body, appointmentId, values }) {
    const contract = await lockedContract(ctx.tx, id);
    if (contract.status !== 'draft') throw new CommandError('conflict', 'contract_sent');
    if (appointmentId !== null && appointmentId !== contract.appointmentId) {
      const appointment = await queries.booking.findAppointment(ctx.tx, appointmentId);
      if (appointment === undefined) throw new CommandError('not_found', 'appointment');
    }
    await queries.contracts.updateContract(
      ctx.tx,
      id,
      { title, body, appointmentId, values },
      ctx.now,
    );
    ctx.entity('contract', id);
    return { saved: true as const };
  },
});

export const contractPutAside = defineCommand({
  name: 'contract.put-aside',
  summary: 'Put a draft contract aside, or bring it back. A sent contract stays.',
  input: z.strictObject({ id: z.uuid(), aside: z.boolean() }),
  output: z.strictObject({ aside: z.boolean() }),
  permission: 'contracts:edit',
  effect: 'write',
  async handler(ctx, { id, aside }) {
    // Only a draft is put aside or brought back; the database refuses it for a sent one too.
    const changed = await queries.contracts.setDraftAside(
      ctx.tx,
      id,
      aside ? ctx.now : null,
      ctx.now,
    );
    if (!changed) throw new CommandError('not_found', 'contract');
    ctx.entity('contract', id);
    return { aside };
  },
});
