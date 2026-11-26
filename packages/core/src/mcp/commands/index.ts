/** The MCP servers' commands (ADR 0057), grouped as the registry names them. */
import { mcpAdmit, mcpCalls, mcpSettle } from './calls.ts';

export const MCP_COMMANDS = {
  mcp: { admit: mcpAdmit, settle: mcpSettle, calls: mcpCalls },
};
