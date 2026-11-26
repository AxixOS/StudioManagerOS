import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

export const MCP_SERVERS = ['studio', 'public'] as const;
export type McpServer = (typeof MCP_SERVERS)[number];

export const MCP_OUTCOMES = ['done', 'proposed', 'refused', 'failed', 'limited'] as const;
export type McpOutcome = (typeof MCP_OUTCOMES)[number];

/**
 * Every call to one of the studio's MCP servers (ADR 0057): which server, who
 * asked, which tool, and what came of it. Reads leave no audit entry in the
 * kernel, so this is how every call is kept; the limits are counted from it.
 */
export const mcpCalls = pgTable(
  'mcp_calls',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    server: text('server').$type<McpServer>().notNull(),
    /** Who asked: the token on the studio server, the sender's daily hash on the public one. */
    caller: text('caller').notNull(),
    /** The person a studio server's token belongs to. */
    userId: uuid('user_id'),
    /** The client the person let in, as the client named itself when it registered. */
    clientId: text('client_id'),
    tool: text('tool').notNull(),
    /** What came of it, once it ran. `limited`: it was over a limit and did not run. */
    outcome: text('outcome').$type<McpOutcome>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('mcp_calls_studio_id_id_key').on(table.studioId, table.id),
    index('mcp_calls_by_caller').on(table.studioId, table.caller, table.createdAt),
    index('mcp_calls_by_studio').on(table.studioId, table.server, table.createdAt),
    check('mcp_calls_server_is_known', sql`${table.server} in ('studio', 'public')`),
    check(
      'mcp_calls_outcome_is_known',
      sql`${table.outcome} is null or ${table.outcome} in ('done', 'proposed', 'refused', 'failed', 'limited')`,
    ),
    check(
      'mcp_calls_studio_server_names_its_person',
      sql`(${table.server} = 'studio') = (${table.userId} is not null)`,
    ),
  ],
);
