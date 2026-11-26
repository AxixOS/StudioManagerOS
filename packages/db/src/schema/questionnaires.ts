import { sql } from 'drizzle-orm';
import {
  check,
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

/** A question as kept (ADR 0058); its key is made once and never changes. */
export type StoredQuestion = {
  key: string;
  kind: 'short' | 'long' | 'choice' | 'choices' | 'date' | 'yes-no';
  label: string;
  help: string;
  required: boolean;
  options: string[];
};
export type StoredAnswers = Record<string, string | string[] | boolean>;

/** A studio's questionnaire: typed questions it sends to clients (ADR 0058). Archived, never deleted. */
export const questionnaires = pgTable(
  'questionnaires',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    title: text('title').notNull(),
    intro: text('intro').notNull().default(''),
    questions: jsonb('questions').$type<StoredQuestion[]>().notNull().default([]),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('questionnaires_studio_id_id_key').on(table.studioId, table.id),
    check('questionnaires_title_is_not_empty', sql`length(btrim(${table.title})) > 0`),
    check('questionnaires_intro_fits', sql`length(${table.intro}) <= 2000`),
  ],
);

/**
 * A questionnaire sent to one client (ADR 0058): a copy of its questions as
 * they were sent, and the answers, kept once against that copy.
 */
export const questionnaireRequests = pgTable(
  'questionnaire_requests',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    questionnaireId: uuid('questionnaire_id').notNull(),
    clientId: uuid('client_id').notNull(),
    /** Its name in the portal's addresses: random, never the id. */
    ref: text('ref').notNull(),
    title: text('title').notNull(),
    intro: text('intro').notNull(),
    questions: jsonb('questions').$type<StoredQuestion[]>().notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
    /** The approved send. The one reminder goes out under it. */
    sendApprovalId: uuid('send_approval_id').notNull(),
    openUntil: timestamp('open_until', { withTimezone: true }).notNull(),
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    answers: jsonb('answers').$type<StoredAnswers>(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('questionnaire_requests_studio_id_id_key').on(table.studioId, table.id),
    unique('questionnaire_requests_ref_key').on(table.ref),
    check('questionnaire_requests_ref_is_a_token', sql`${table.ref} ~ '^[a-f0-9]{32}$'`),
    check(
      'questionnaire_requests_answered_once',
      sql`(${table.answers} is null) = (${table.answeredAt} is null)`,
    ),
    foreignKey({
      name: 'questionnaire_requests_questionnaire_fk',
      columns: [table.studioId, table.questionnaireId],
      foreignColumns: [questionnaires.studioId, questionnaires.id],
    }),
    foreignKey({
      name: 'questionnaire_requests_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    index('questionnaire_requests_client_idx').on(table.studioId, table.clientId),
    index('questionnaire_requests_open_idx').on(table.openUntil),
  ],
);
