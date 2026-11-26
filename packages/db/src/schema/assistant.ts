import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';
import { users } from './identity.ts';

export const CONVERSATION_STATES = ['idle', 'working', 'failed', 'paused'] as const;
export type ConversationState = (typeof CONVERSATION_STATES)[number];

export const MESSAGE_KINDS = ['question', 'answer', 'results', 'notice'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/**
 * A message as the screen and the stand-in read it (ADR 0056). What the model
 * itself wrote, thinking included, is kept beside it as written.
 */
export type AssistantBlock =
  | { type: 'text'; text: string }
  /** A command the model called, by the command's own name. */
  | { type: 'tool_use'; id: string; command: string; input: unknown }
  | {
      type: 'tool_result';
      toolUseId: string;
      command: string;
      /** `done`: a read ran. `proposed`: a person decides. `refused`: the kernel said no. `failed`: it went wrong. */
      outcome: 'done' | 'proposed' | 'refused' | 'failed';
      proposalId: string | null;
      /** Why it was refused or failed, as a code. */
      code: string | null;
      /** What the model was given back, exactly. */
      content: string;
    }
  /** Something the assistant says by itself, as a code the screen translates. */
  | { type: 'notice'; code: string };

/**
 * One person's conversation with the assistant (ADR 0056). Its prompt and
 * tools are fixed when it starts and kept as written, so the model's earlier
 * reasoning stays valid; the database refuses to change the tools once set.
 */
export const assistantConversations = pgTable(
  'assistant_conversations',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    /** The first question, cut short: how the list names it. */
    title: text('title').notNull(),
    /** The edition of the system prompt it was started with. */
    promptVersion: integer('prompt_version').notNull(),
    /** The tool definitions, as sent to the model: set by its first answer, never changed. */
    tools: text('tools'),
    state: text('state').$type<ConversationState>().notNull().default('working'),
    /** Why the last answer failed or paused, as a code. */
    failure: text('failure'),
    questions: integer('questions').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('assistant_conversations_studio_id_id_key').on(table.studioId, table.id),
    index('assistant_conversations_by_person').on(table.studioId, table.userId, table.updatedAt),
    check(
      'assistant_conversations_state_is_known',
      sql`${table.state} in ('idle', 'working', 'failed', 'paused')`,
    ),
    check(
      'assistant_conversations_failure_says_why',
      sql`(${table.state} in ('failed', 'paused')) = (${table.failure} is not null)`,
    ),
    check('assistant_conversations_title_is_short', sql`char_length(${table.title}) <= 120`),
    check('assistant_conversations_questions_count', sql`${table.questions} >= 0`),
  ],
);

/**
 * What was said in a conversation, in order: a question, the model's answer,
 * the results of the commands it called, or a notice. Append-only: the app
 * may add a message and never change or remove one.
 */
export const assistantMessages = pgTable(
  'assistant_messages',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    conversationId: uuid('conversation_id').notNull(),
    seq: integer('seq').notNull(),
    kind: text('kind').$type<MessageKind>().notNull(),
    blocks: jsonb('blocks').$type<AssistantBlock[]>().notNull(),
    /** The model's own answer, byte for byte, to be sent back unchanged. Only on an answer. */
    providerContent: text('provider_content'),
    /** The model that wrote an answer. */
    model: text('model'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('assistant_messages_studio_id_id_key').on(table.studioId, table.id),
    unique('assistant_messages_in_order').on(table.conversationId, table.seq),
    foreignKey({
      name: 'assistant_messages_conversation_fk',
      columns: [table.studioId, table.conversationId],
      foreignColumns: [assistantConversations.studioId, assistantConversations.id],
    }),
    check(
      'assistant_messages_kind_is_known',
      sql`${table.kind} in ('question', 'answer', 'results', 'notice')`,
    ),
    check('assistant_messages_seq_counts', sql`${table.seq} >= 0`),
    check(
      'assistant_messages_only_answers_have_a_model',
      sql`(${table.kind} = 'answer') = (${table.model} is not null)`,
    ),
  ],
);
