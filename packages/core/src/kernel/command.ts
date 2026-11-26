/**
 * What a command is (ADR 0020). Every business action is one of these, and the
 * admin, the jobs, the assistant and the MCP servers all call the same ones.
 */
import type { StudioTx } from '@studio/db';
import type { z } from 'zod';
import type { Permission } from '../auth/permissions.ts';
import type { EventData, EventName } from '../events.ts';
import { actorHolds, type Actor } from './actors.ts';

export const EFFECTS = [
  'read',
  'draft',
  'write',
  'send',
  'charge',
  'delete',
  'publish',
  'issue',
] as const;
export type Effect = (typeof EFFECTS)[number];

/** Effects that reach the outside world or cannot be undone. They never run without a person. */
export const CONSEQUENTIAL: readonly Effect[] = ['send', 'charge', 'delete', 'publish', 'issue'];

export const isConsequential = (effect: Effect): boolean => CONSEQUENTIAL.includes(effect);

export const CATEGORIES = [
  'business',
  'platform-admin',
  'credentials',
  'accounts',
  'webhooks',
  'data-sync',
  'data-export',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Never reachable from an assistant or an MCP client, whatever their effect (CLAUDE.md, "Never"). */
export const NEVER_EXPOSED: readonly Category[] = CATEGORIES.filter(
  (category) => category !== 'business',
);

/** What an AI-facing door may do with a command. The default is `never`. */
export type AiExposure = 'never' | 'read' | 'propose';

export interface Exposure {
  assistant: AiExposure;
  mcpStudio: AiExposure;
  /** Only for commands whose output is a public DTO. */
  mcpPublic: boolean;
  /** The studio's public site. Only for reads whose output is a public DTO. */
  site: boolean;
  /**
   * A form on the studio's public site may hand this in (ADR 0045). Only for a
   * `write`: a visitor's one write is an enquiry, never anything consequential.
   */
  siteForm: boolean;
  /**
   * A client signed in to the studio's portal may run this (ADR 0053). Only for a
   * read or a write whose output is a portal DTO; never anything consequential.
   */
  portal: boolean;
}

/** What a person is shown before approving: labelled facts, no prose, so any language can render it. */
export interface Preview {
  facts: { key: string; value: string }[];
}

export interface CommandContext {
  readonly studioId: string;
  readonly actor: Actor;
  /** One transaction, scoped to the studio. Everything the command does commits or rolls back together. */
  readonly tx: StudioTx;
  readonly now: Date;
  /**
   * The proposal a person approved for this run, or `null` when it runs directly.
   * A standing approval keeps it, so what a job later does under it can name it (ADR 0020).
   */
  readonly approvalId: string | null;
  /** Queues an event for the job system, in the same transaction. */
  emit<Name extends EventName>(name: Name, data: EventData<Name>): Promise<void>;
  /** Names what the command acted on, for the audit entry. */
  entity(type: string, id: string): void;
}

export interface CommandSpec<I extends z.ZodType, O extends z.ZodType> {
  /** `<feature>.<action>`, e.g. `member.invite`. */
  name: string;
  /** One line for people and, later, for AI tool descriptions. */
  summary: string;
  input: I;
  output: O;
  permission: Permission;
  effect: Effect;
  /** `new-studio`: the command creates the studio it runs in. Default: `studio`. */
  scope?: 'studio' | 'new-studio';
  category?: Category;
  exposure?: Partial<Exposure>;
  /** How long a proposal of this command can be approved. Default: 24 hours. */
  proposalTtlSeconds?: number;
  /** What the audit log keeps of the input. Default: the whole validated input. */
  redact?: (input: z.output<I>) => unknown;
  /**
   * A success leaves no audit entry. Only for a save of work in progress that
   * an editor makes every few seconds (ADR 0037): the row it writes says who
   * saved last, and the version that is cut from it is audited like any other.
   * A refusal or a failure is still recorded. Only a `draft` may be quiet.
   */
  quiet?: boolean;
  /** Required for every command that can become a proposal. Reads only. */
  preview?: (ctx: CommandContext, input: z.output<I>) => Promise<Preview>;
  handler: (ctx: CommandContext, input: z.output<I>) => Promise<z.input<O>>;
}

export interface Command<
  I extends z.ZodType = z.ZodType,
  O extends z.ZodType = z.ZodType,
> extends Required<
  Pick<
    CommandSpec<I, O>,
    'name' | 'summary' | 'input' | 'output' | 'permission' | 'effect' | 'handler'
  >
> {
  readonly scope: 'studio' | 'new-studio';
  readonly category: Category;
  readonly exposure: Exposure;
  readonly proposalTtlSeconds: number;
  readonly redact: (input: z.output<I>) => unknown;
  readonly quiet: boolean;
  readonly preview: ((ctx: CommandContext, input: z.output<I>) => Promise<Preview>) | undefined;
}

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*\.[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const DAY = 24 * 60 * 60;

export function defineCommand<I extends z.ZodType, O extends z.ZodType>(
  spec: CommandSpec<I, O>,
): Command<I, O> {
  if (!NAME.test(spec.name)) {
    throw new Error(`Command name "${spec.name}" must look like "feature.action".`);
  }
  const exposure: Exposure = {
    assistant: 'never',
    mcpStudio: 'never',
    mcpPublic: false,
    site: false,
    siteForm: false,
    portal: false,
    ...spec.exposure,
  };
  const canBeProposed =
    isConsequential(spec.effect) ||
    exposure.assistant === 'propose' ||
    exposure.mcpStudio === 'propose';
  if (canBeProposed && spec.preview === undefined) {
    throw new Error(`Command "${spec.name}" can become a proposal, so it needs a preview.`);
  }
  if (exposure.siteForm && spec.effect !== 'write') {
    throw new Error(`Command "${spec.name}" is a form on the public site, so it must be a write.`);
  }
  if (exposure.portal && spec.effect !== 'read' && spec.effect !== 'write') {
    throw new Error(
      `Command "${spec.name}" is open to the portal, so it must be a read or a write.`,
    );
  }
  if (spec.quiet === true && (spec.effect !== 'draft' || canBeProposed)) {
    throw new Error(
      `Command "${spec.name}" is quiet, so it must be a draft nobody has to approve.`,
    );
  }
  return Object.freeze({
    name: spec.name,
    summary: spec.summary,
    input: spec.input,
    output: spec.output,
    permission: spec.permission,
    effect: spec.effect,
    scope: spec.scope ?? 'studio',
    category: spec.category ?? 'business',
    exposure: Object.freeze(exposure),
    proposalTtlSeconds: spec.proposalTtlSeconds ?? DAY,
    redact: spec.redact ?? ((input: z.output<I>): unknown => input),
    quiet: spec.quiet ?? false,
    preview: spec.preview,
    handler: spec.handler,
  });
}

export type Decision = 'run' | 'propose' | 'denied';

/**
 * The one place that decides what happens when an actor calls a command:
 * run it now, store it as a proposal for a person, or refuse.
 */
export function decide(command: Command, actor: Actor): Decision {
  switch (actor.kind) {
    case 'user':
    case 'system':
      if (!actorHolds(actor, command.permission)) return 'denied';
      return isConsequential(command.effect) ? 'propose' : 'run';

    case 'assistant':
    case 'mcp-studio': {
      if (NEVER_EXPOSED.includes(command.category)) return 'denied';
      const exposure =
        actor.kind === 'assistant' ? command.exposure.assistant : command.exposure.mcpStudio;
      if (exposure === 'never' || !actorHolds(actor, command.permission)) return 'denied';
      // An AI door reads directly and proposes everything else.
      return exposure === 'read' && command.effect === 'read' ? 'run' : 'propose';
    }

    case 'mcp-public':
      if (NEVER_EXPOSED.includes(command.category) || !command.exposure.mcpPublic) return 'denied';
      return isConsequential(command.effect) ? 'propose' : 'run';

    case 'visitor':
      // A visitor reads what a command opens to the public site, and hands in a form that
      // opens itself to it (ADR 0045). Nothing else, and never a proposal.
      if (NEVER_EXPOSED.includes(command.category)) return 'denied';
      if (command.exposure.site && command.effect === 'read') return 'run';
      if (command.exposure.siteForm && command.effect === 'write') return 'run';
      return 'denied';

    case 'client':
      // A client in the portal reads and writes what a command opens to it (ADR 0053),
      // and never proposes anything.
      if (NEVER_EXPOSED.includes(command.category) || !command.exposure.portal) return 'denied';
      return command.effect === 'read' || command.effect === 'write' ? 'run' : 'denied';
  }
}
