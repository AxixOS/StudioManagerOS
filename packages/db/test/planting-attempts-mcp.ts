/** The planting attempt of the MCP servers' table (ADR 0057): it must be refused by row-level security. */
import { schema, type Database } from '../src/index.ts';

export const mcpPlantings = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  mcp_calls: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.mcpCalls).values({
        studioId: B,
        server: 'public',
        caller: 'planted',
        tool: 'planted',
      }),
    ),
});
