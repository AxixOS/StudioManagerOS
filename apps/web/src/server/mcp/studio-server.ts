/**
 * The studio MCP server's tools (ADR 0057): the registry's commands open to it,
 * that the person's role holds, generated as the assistant's are. Reads run;
 * everything else becomes a proposal that waits on the app's Waiting for
 * approval page.
 */
import { allCommands, registry } from '@studio/core';
import { commandOfTool, runsAtOnce, toolsFor } from '@studio/core/assistant';
import type { McpStudioActor } from '@studio/core/kernel';
import { fromJsonSchema, McpServer, type JsonSchemaType } from '@modelcontextprotocol/server';
import { product } from '@studio/config/product';
import { callTool } from './tool-call.ts';

export function studioServer(context: {
  actor: McpStudioActor & { role: NonNullable<McpStudioActor['role']> };
  clientId: string;
  /** Where a proposal waits for a person. */
  approvalsAt: string;
}): McpServer {
  const server = new McpServer({ name: `${product.name} studio`, version: '1.0.0' });
  for (const tool of toolsFor(allCommands, context.actor.role, 'mcpStudio')) {
    const name = commandOfTool(tool.name);
    const command = name === undefined ? undefined : registry.get(name);
    if (command === undefined) continue;
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: fromJsonSchema(tool.inputSchema as JsonSchemaType),
        annotations: { readOnlyHint: runsAtOnce(command, 'mcpStudio') },
      },
      (args) =>
        callTool(
          {
            studioId: context.actor.studioId,
            server: 'studio',
            caller: context.actor.tokenId,
            userId: context.actor.userId,
            clientId: context.clientId,
            actor: context.actor,
          },
          tool.name,
          command,
          args,
          { afterProposal: `A person approves or dismisses it here: ${context.approvalsAt}` },
        ),
    );
  }
  return server;
}
