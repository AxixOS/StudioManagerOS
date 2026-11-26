/**
 * Tasks and automations (ADR 0059): what there is to do, and the rules that
 * add it when something happens, each run once per trigger.
 */
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { automationRuns, automations, clients, tasks } from '../schema/index.ts';

export type Task = typeof tasks.$inferSelect;
export type Automation = typeof automations.$inferSelect;

export async function insertTask(tx: StudioTx, task: typeof tasks.$inferInsert): Promise<Task> {
  const rows = await tx.insert(tasks).values(task).returning();
  return rows[0] as Task;
}

export async function findTask(tx: StudioTx, id: string): Promise<Task | undefined> {
  const rows = await tx.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  return rows[0];
}

export async function updateTask(
  tx: StudioTx,
  id: string,
  change: Partial<Pick<Task, 'title' | 'notes' | 'dueOn' | 'assigneeId' | 'clientId' | 'doneAt'>>,
  now: Date,
): Promise<void> {
  await tx
    .update(tasks)
    .set({ ...change, updatedAt: now })
    .where(eq(tasks.id, id));
}

/** Tasks open or done, of one client or of everybody, the soonest due first. */
export async function listTasks(
  tx: StudioTx,
  of: { done: boolean; clientId?: string; assigneeId?: string },
) {
  return tx
    .select({
      id: tasks.id,
      title: tasks.title,
      notes: tasks.notes,
      dueOn: tasks.dueOn,
      assigneeId: tasks.assigneeId,
      clientId: tasks.clientId,
      clientName: sql<string | null>`btrim(${clients.firstName} || ' ' || ${clients.lastName})`,
      automationId: tasks.automationId,
      doneAt: tasks.doneAt,
      createdAt: tasks.createdAt,
    })
    .from(tasks)
    .leftJoin(clients, and(eq(clients.studioId, tasks.studioId), eq(clients.id, tasks.clientId)))
    .where(
      and(
        of.done ? isNotNull(tasks.doneAt) : isNull(tasks.doneAt),
        of.clientId === undefined ? undefined : eq(tasks.clientId, of.clientId),
        of.assigneeId === undefined ? undefined : eq(tasks.assigneeId, of.assigneeId),
      ),
    )
    .orderBy(
      of.done ? desc(tasks.doneAt) : sql`${tasks.dueOn} asc nulls last`,
      asc(tasks.createdAt),
    )
    .limit(500);
}

// ── Automations ─────────────────────────────────────────────────────────────

export async function insertAutomation(
  tx: StudioTx,
  automation: typeof automations.$inferInsert,
): Promise<Automation> {
  const rows = await tx.insert(automations).values(automation).returning();
  return rows[0] as Automation;
}

export async function findAutomation(tx: StudioTx, id: string): Promise<Automation | undefined> {
  const rows = await tx.select().from(automations).where(eq(automations.id, id)).limit(1);
  return rows[0];
}

export async function updateAutomation(
  tx: StudioTx,
  id: string,
  change: Partial<Pick<Automation, 'name' | 'trigger' | 'action' | 'enabled'>>,
  now: Date,
): Promise<void> {
  await tx
    .update(automations)
    .set({ ...change, updatedAt: now })
    .where(eq(automations.id, id));
}

export async function listAutomations(tx: StudioTx): Promise<Automation[]> {
  return tx.select().from(automations).orderBy(asc(automations.name), asc(automations.id));
}

/** The switched-on automations of one trigger, and of no other. */
export async function automationsFor(
  tx: StudioTx,
  trigger: Automation['trigger'],
): Promise<Automation[]> {
  return tx
    .select()
    .from(automations)
    .where(and(eq(automations.trigger, trigger), eq(automations.enabled, 'on')))
    .orderBy(asc(automations.id));
}

/** Claims the one run of an automation for a trigger: `false` when it ran already. */
export async function claimRun(
  tx: StudioTx,
  run: typeof automationRuns.$inferInsert,
): Promise<string | undefined> {
  const rows = await tx
    .insert(automationRuns)
    .values(run)
    .onConflictDoNothing({
      target: [automationRuns.studioId, automationRuns.automationId, automationRuns.triggerKey],
    })
    .returning({ id: automationRuns.id });
  return rows[0]?.id;
}

export async function keepRunTask(tx: StudioTx, runId: string, taskId: string): Promise<void> {
  await tx.update(automationRuns).set({ taskId }).where(eq(automationRuns.id, runId));
}

/** The run of an automation for a trigger, with the task it added if it did. */
export async function runOf(
  tx: StudioTx,
  automationId: string,
  triggerKey: string,
): Promise<{ id: string; taskId: string | null } | undefined> {
  const rows = await tx
    .select({ id: automationRuns.id, taskId: automationRuns.taskId })
    .from(automationRuns)
    .where(
      and(eq(automationRuns.automationId, automationId), eq(automationRuns.triggerKey, triggerKey)),
    )
    .limit(1);
  return rows[0];
}
