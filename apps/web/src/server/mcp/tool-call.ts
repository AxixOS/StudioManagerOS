/**
 * One tool call of an MCP server (ADR 0057): kept and counted for the limits
 * before it runs, run through the kernel as the server's actor, and given its
 * outcome. What a command answered goes back in the same envelope as the
 * assistant's, so a client's model reads it as data.
 */
import { commands } from '@studio/core';
import { resultForModel, type ToolOutcome } from '@studio/core/assistant';
import { isCommandError, type Actor, type Command } from '@studio/core/kernel';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { getKernel } from '@/server/kernel.ts';

export interface CallContext {
  studioId: string;
  server: 'studio' | 'public';
  caller: string;
  userId: string | null;
  clientId: string | null;
  actor: Actor;
}

const routes = (studioId: string) =>
  ({ kind: 'system', door: 'system', source: 'mcp', studioId }) as const;

const text = (body: string, isError = false): CallToolResult => ({
  content: [{ type: 'text', text: body }],
  ...(isError ? { isError: true } : {}),
});

/**
 * Runs `command` with `input` for one tool call. `shape` turns a done answer into
 * what the client is given (the public server leaves ids out); `after` adds a line
 * after the envelope, such as where a proposal waits.
 */
export async function callTool(
  context: CallContext,
  tool: string,
  command: Command,
  input: unknown,
  options: {
    shape?: (output: unknown) => unknown;
    afterProposal?: string;
  } = {},
): Promise<CallToolResult> {
  const kernel = getKernel();
  const admitted = await kernel.run(
    commands.mcp.admit,
    {
      server: context.server,
      caller: context.caller,
      userId: context.userId,
      clientId: context.clientId,
      tool,
    },
    routes(context.studioId),
  );
  if (admitted.status !== 'done') throw new Error('Keeping a call must not need approval.');
  if (!admitted.output.admitted) {
    return text('Too many calls in the last minute. Wait a minute, then try again.', true);
  }

  let outcome: ToolOutcome;
  try {
    const result = await kernel.run(command, input, context.actor);
    outcome =
      result.status === 'done'
        ? { outcome: 'done', output: options.shape?.(result.output) ?? result.output }
        : { outcome: 'proposed', proposalId: result.proposal.id, preview: result.proposal.preview };
  } catch (error) {
    if (!isCommandError(error)) throw error;
    const code = error.reason === undefined ? error.code : `${error.code}:${error.reason}`;
    outcome = { outcome: error.code === 'forbidden' ? 'refused' : 'failed', code };
  }

  await kernel.run(
    commands.mcp.settle,
    { callId: admitted.output.callId, outcome: outcome.outcome },
    routes(context.studioId),
  );
  const envelope = resultForModel(command.name, outcome);
  if (outcome.outcome === 'proposed' && options.afterProposal !== undefined) {
    return text(`${envelope}\n${options.afterProposal}`);
  }
  return text(envelope, outcome.outcome === 'refused' || outcome.outcome === 'failed');
}
