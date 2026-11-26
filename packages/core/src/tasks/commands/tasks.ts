/**
 * Tasks (ADR 0059): something to do, by a day, for somebody, about a client.
 * Added by a person or by an automation through the same command; finished
 * and reopened, never deleted.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';

const taskSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  notes: z.string(),
  dueOn: z.iso.date().nullable(),
  assigneeId: z.uuid().nullable(),
  client: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
  /** Added by an automation rather than a person. */
  automatic: z.boolean(),
  doneAt: z.iso.datetime().nullable(),
});

export const taskList = defineCommand({
  name: 'task.list',
  summary: "List the studio's tasks: the open ones, soonest due first, or the finished ones.",
  input: z.strictObject({
    done: z.boolean().default(false),
    clientId: z.uuid().optional(),
    mine: z.boolean().default(false),
  }),
  output: z.strictObject({ tasks: z.array(taskSchema) }),
  permission: 'tasks:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, { done, clientId, mine }) {
    const assignee = mine && 'userId' in ctx.actor ? ctx.actor.userId : undefined;
    const rows = await queries.tasks.listTasks(ctx.tx, {
      done,
      ...(clientId === undefined ? {} : { clientId }),
      ...(assignee === undefined ? {} : { assigneeId: assignee }),
    });
    return {
      tasks: rows.map((row) => ({
        id: row.id,
        title: row.title,
        notes: row.notes,
        dueOn: row.dueOn,
        assigneeId: row.assigneeId,
        client:
          row.clientId === null ? null : { id: row.clientId, name: (row.clientName ?? '').trim() },
        automatic: row.automationId !== null,
        doneAt: row.doneAt?.toISOString() ?? null,
      })),
    };
  },
});

const fields = {
  title: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(4000).default(''),
  dueOn: z.iso.date().nullable().default(null),
  assigneeId: z.uuid().nullable().default(null),
  clientId: z.uuid().nullable().default(null),
};

/** The person a task is for works in the studio; the client it is about is one of its clients. */
async function checkLinks(
  tx: Parameters<typeof queries.tasks.findTask>[0],
  { assigneeId, clientId }: { assigneeId: string | null; clientId: string | null },
): Promise<void> {
  if (assigneeId !== null) {
    if ((await queries.members.findMemberByUser(tx, assigneeId)) === undefined) {
      throw new CommandError('invalid_input', 'assignee', [
        { path: 'assigneeId', code: 'not_a_member' },
      ]);
    }
  }
  if (clientId !== null && (await queries.clients.findClient(tx, clientId)) === undefined) {
    throw new CommandError('not_found', 'client');
  }
}

export const taskAdd = defineCommand({
  name: 'task.add',
  summary: 'Add a task: what to do, by when, for whom, about which client.',
  input: z.strictObject({ ...fields, automationId: z.uuid().nullable().default(null) }),
  output: z.strictObject({ id: z.uuid() }),
  permission: 'tasks:edit',
  effect: 'write',
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  preview(_ctx, input) {
    return Promise.resolve({
      facts: [
        { key: 'title', value: input.title },
        ...(input.dueOn === null ? [] : [{ key: 'dueOn', value: input.dueOn }]),
      ],
    });
  },
  async handler(ctx, input) {
    // Only the jobs app names an automation: a person's task is a person's.
    if (input.automationId !== null && ctx.actor.kind !== 'system') {
      throw new CommandError('forbidden', 'automation_only');
    }
    await checkLinks(ctx.tx, input);
    const row = await queries.tasks.insertTask(ctx.tx, {
      studioId: ctx.studioId,
      title: input.title,
      notes: input.notes,
      dueOn: input.dueOn,
      assigneeId: input.assigneeId,
      clientId: input.clientId,
      automationId: input.automationId,
      createdByType: ctx.actor.kind,
      createdById: actorId(ctx.actor),
    });
    ctx.entity('task', row.id);
    return { id: row.id };
  },
});

export const taskUpdate = defineCommand({
  name: 'task.update',
  summary: 'Change a task: its title, notes, day, who it is for, or the client it is about.',
  input: z.strictObject({ id: z.uuid(), ...fields }),
  output: z.strictObject({ saved: z.literal(true) }),
  permission: 'tasks:edit',
  effect: 'write',
  async handler(ctx, { id, ...change }) {
    if ((await queries.tasks.findTask(ctx.tx, id)) === undefined) {
      throw new CommandError('not_found', 'task');
    }
    await checkLinks(ctx.tx, change);
    await queries.tasks.updateTask(ctx.tx, id, change, ctx.now);
    ctx.entity('task', id);
    return { saved: true as const };
  },
});

export const taskDone = defineCommand({
  name: 'task.done',
  summary: 'Finish a task, or open it again.',
  input: z.strictObject({ id: z.uuid(), done: z.boolean() }),
  output: z.strictObject({ done: z.boolean() }),
  permission: 'tasks:edit',
  effect: 'write',
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  async preview(ctx, { id, done }) {
    const task = await queries.tasks.findTask(ctx.tx, id);
    return {
      facts: [
        { key: 'title', value: task?.title ?? '' },
        { key: 'done', value: done ? 'yes' : 'no' },
      ],
    };
  },
  async handler(ctx, { id, done }) {
    const task = await queries.tasks.findTask(ctx.tx, id);
    if (task === undefined) throw new CommandError('not_found', 'task');
    await queries.tasks.updateTask(
      ctx.tx,
      id,
      { doneAt: done ? (task.doneAt ?? ctx.now) : null },
      ctx.now,
    );
    ctx.entity('task', id);
    return { done };
  },
});
