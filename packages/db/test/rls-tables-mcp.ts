/** The MCP servers' table of the catalogue (ADR 0057): a call gets its outcome, and nothing else changes. */
import type { Expected } from './rls-tables.ts';

export const MCP_TABLES: Record<string, Expected> = {
  mcp_calls: { kind: 'tenant', grants: ['INSERT', 'SELECT'], updatable: ['outcome'] },
};
