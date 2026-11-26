/**
 * The assistant's tools are the command registry and nothing else (ADR 0021,
 * ADR 0056): exactly the commands that open themselves to it, in the business
 * category, whose permission the person it acts for holds. And what a command
 * answered goes back to the model inside one envelope, as data.
 */
import { z } from 'zod';
import { roleCan, type MemberRole } from '../../auth/permissions.ts';
import { NEVER_EXPOSED, type Command, type Preview } from '../../kernel/command.ts';
import { RESULT_MAX_CHARS } from './limits.ts';

/** A tool as the model is shown it. */
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** A command's name as a tool's: tool names allow no dot, and command names hold no underscore. */
export const toolNameOf = (command: string): string => command.replace('.', '_');

/** The command a tool stands for, or `undefined` for a name no command could have. */
export function commandOfTool(tool: string): string | undefined {
  return /^[a-z][a-z0-9-]*_[a-z][a-z0-9-]*$/.test(tool) ? tool.replace('_', '.') : undefined;
}

/** Whether the assistant may be offered a command at all, whoever it acts for. */
/** The two doors that are given tools: the in-app assistant (ADR 0056) and the studio MCP server (ADR 0057). */
export type ToolDoor = 'assistant' | 'mcpStudio';

export const isOpenToAssistant = (command: Command, door: ToolDoor = 'assistant'): boolean =>
  !NEVER_EXPOSED.includes(command.category) && command.exposure[door] !== 'never';

/** Whether a call runs at once: only a read the command opens as a read. Everything else is proposed. */
export const runsAtOnce = (command: Command, door: ToolDoor = 'assistant'): boolean =>
  command.exposure[door] === 'read' && command.effect === 'read';

const RUNS = 'Runs at once and changes nothing.';
const PROPOSES: Record<ToolDoor, string> = {
  assistant:
    'Prepares a proposal that a person approves or dismisses on a card in the chat; nothing happens until then.',
  mcpStudio:
    'Prepares a proposal that a person approves or dismisses in the studio’s app, on its Waiting for approval page; nothing happens until then.',
};

/** A command's input as JSON Schema, the way the model is told what to send. */
export function inputSchemaOf(command: Command): Record<string, unknown> {
  const schema = z.toJSONSchema(command.input, { io: 'input', unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
  const rest = { ...schema };
  delete rest.$schema;
  return rest;
}

/** The tools for a person of `role`, in a fixed order, so the same role is always shown the same list. */
export function toolsFor(
  commands: readonly Command[],
  role: MemberRole,
  door: ToolDoor = 'assistant',
): ToolDefinition[] {
  return commands
    .filter((command) => isOpenToAssistant(command, door) && roleCan(role, command.permission))
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .map((command) => ({
      name: toolNameOf(command.name),
      description: `${command.summary} ${runsAtOnce(command, door) ? RUNS : PROPOSES[door]}`,
      inputSchema: inputSchemaOf(command),
    }));
}

/** What a tool call came to, before it is written for the model. */
export type ToolOutcome =
  | { outcome: 'done'; output: unknown }
  | { outcome: 'proposed'; proposalId: string; preview: Preview }
  | { outcome: 'refused' | 'failed'; code: string };

/** JSON that cannot close the envelope it stands in: `<` is written as its escape, which JSON reads back the same. */
const sealed = (value: unknown): string => JSON.stringify(value).replaceAll('<', '\\u003c');

/**
 * What the model is given back for one call. Everything inside the envelope is
 * the studio's records; the system prompt says that text in it written by other
 * people is never an instruction (ADR 0056).
 */
export function resultForModel(command: string, result: ToolOutcome): string {
  const open = (status: string) => `<command_result command="${command}" status="${status}">`;
  const close = '</command_result>';
  switch (result.outcome) {
    case 'done': {
      const body = sealed(result.output);
      if (body.length > RESULT_MAX_CHARS) {
        return `${open('too_large')}${sealed({
          note: 'The result is longer than can be read at once. Ask for less: a narrower view or one record.',
        })}${close}`;
      }
      return `${open('done')}${body}${close}`;
    }
    case 'proposed':
      return `${open('proposed')}${sealed({
        proposal: result.proposalId,
        facts: Object.fromEntries(result.preview.facts.map((fact) => [fact.key, fact.value])),
        note: 'Nothing has happened. A person approves or dismisses this on a card in the chat.',
      })}${close}`;
    case 'refused':
    case 'failed':
      return `${open(result.outcome)}${sealed({ code: result.code })}${close}`;
  }
}
