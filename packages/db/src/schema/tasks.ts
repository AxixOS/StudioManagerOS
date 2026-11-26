import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { clients } from './clients.ts';
import { studios } from './studios.ts';

/** What an automation does when its trigger happens (ADR 0059): one action. */
export type AutomationAction = {
  kind: 'add-task';
  title: string;
  dueInDays: number;
  /** The member it is for, or `null` for nobody in particular. */
  assigneeId: string | null;
};

/** Something to do (ADR 0059): for somebody, by a day, about a client. Finished and reopened, not deleted. */
export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    title: text('title').notNull(),
    notes: text('notes').notNull().default(''),
    dueOn: date('due_on'),
    assigneeId: uuid('assignee_id'),
    clientId: uuid('client_id'),
    /** The automation that added it, if one did. */
    automationId: uuid('automation_id'),
    doneAt: timestamp('done_at', { withTimezone: true }),
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('tasks_studio_id_id_key').on(table.studioId, table.id),
    check('tasks_title_fits', sql`length(btrim(${table.title})) between 1 and 200`),
    check('tasks_notes_fit', sql`length(${table.notes}) <= 4000`),
    foreignKey({
      name: 'tasks_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    index('tasks_open_idx').on(table.studioId, table.doneAt, table.dueOn),
  ],
);

/** A trigger and one action (ADR 0059). Each rule runs once per trigger, and only for its own. */
export const automations = pgTable(
  'automations',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    name: text('name').notNull(),
    trigger: text('trigger')
      .$type<'booking-confirmed' | 'enquiry-received' | 'contract-executed'>()
      .notNull(),
    action: jsonb('action').$type<AutomationAction>().notNull(),
    enabled: text('enabled').$type<'on' | 'off'>().notNull().default('on'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('automations_studio_id_id_key').on(table.studioId, table.id),
    check('automations_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
    check(
      'automations_trigger_is_known',
      sql`${table.trigger} in ('booking-confirmed', 'enquiry-received', 'contract-executed')`,
    ),
    check('automations_enabled_is_known', sql`${table.enabled} in ('on', 'off')`),
  ],
);

/** One automation run for one trigger: it runs once. */
export const automationRuns = pgTable(
  'automation_runs',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    automationId: uuid('automation_id').notNull(),
    /** What it ran for: `booking:<id>`, `lead:<id>` or `contract:<id>`. */
    triggerKey: text('trigger_key').notNull(),
    taskId: uuid('task_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('automation_runs_studio_id_id_key').on(table.studioId, table.id),
    unique('automation_runs_once').on(table.studioId, table.automationId, table.triggerKey),
    foreignKey({
      name: 'automation_runs_automation_fk',
      columns: [table.studioId, table.automationId],
      foreignColumns: [automations.studioId, automations.id],
    }),
    foreignKey({
      name: 'automation_runs_task_fk',
      columns: [table.studioId, table.taskId],
      foreignColumns: [tasks.studioId, tasks.id],
    }),
  ],
);
