/**
 * The only way to execute a command (ADR 0020):
 *   validate the input, decide (run, propose or refuse), run the handler in one
 *   studio transaction together with its audit entry and its outbox events,
 *   validate the output, then hand the events to the job system.
 *
 * Approving a proposal is deliberately NOT a command. It is a method here that
 * only a signed-in person in the admin can call, so no assistant, MCP client
 * or job can ever reach it.
 */
import { queries, type Database, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { EVENTS, type EventData, type EventName } from '../events.ts';
import { actorHolds, actorId, type Actor } from './actors.ts';
import { decide, type Command, type CommandContext, type Preview } from './command.ts';
import { CommandError, isCommandError, issuesOf } from './errors.ts';
import { canonicalJson, proposalHash } from './hash.ts';
import { uuidv7 } from './ids.ts';
import type { Registry } from './registry.ts';
import type { Relay } from './relay.ts';

type OutboxEvent = queries.outbox.OutboxEvent;
type Outcome = 'ok' | 'proposed' | 'dismissed' | 'denied' | 'failed';

export interface ProposalView {
  id: string;
  command: string;
  preview: Preview;
  expiresAt: Date;
}

export type CommandResult<Output> =
  { status: 'done'; output: Output } | { status: 'proposed'; proposal: ProposalView };

export interface Kernel {
  /** Runs a command, or stores it as a proposal when a person has to approve it first. */
  run<I extends z.ZodType, O extends z.ZodType>(
    command: Command<I, O>,
    input: z.input<I>,
    actor: Actor,
  ): Promise<CommandResult<z.output<O>>>;
  /** The same, for doors that receive the command name as text (assistant, MCP). */
  runByName(name: string, input: unknown, actor: Actor): Promise<CommandResult<unknown>>;
  /** Runs a stored proposal exactly as it was shown. Only for a person in the admin. */
  approve(proposalId: string, actor: Actor): Promise<{ command: string; output: unknown }>;
  /** Closes a proposal without running it. */
  dismiss(proposalId: string, actor: Actor): Promise<void>;
}

export interface KernelOptions {
  db: Database;
  registry: Registry;
  relay: Relay;
  now?: () => Date;
}

const isUuid = (value: string): boolean => z.uuid().safeParse(value).success;

/** Strangers leave no trace in a studio's audit log; members, jobs and signed-in clients always do. */
const isAudited = (actor: Actor): boolean => {
  if (actor.kind === 'system' || actor.kind === 'client') return true;
  if (actor.kind === 'mcp-public' || actor.kind === 'visitor') return false;
  return actor.role !== null;
};

/** Nobody signed in: a visitor of the public site, or a visitor's AI client. */
const isAnonymous = (actor: Actor): boolean =>
  actor.kind === 'visitor' || actor.kind === 'mcp-public';

/** Looking is not an action: a page of the admin, the public site or the portal leaves no entry. */
const isPlainRead = (command: Command, actor: Actor): boolean =>
  command.effect === 'read' &&
  (actor.door === 'ui' || actor.door === 'site' || actor.door === 'portal');

export function createKernel(options: KernelOptions): Kernel {
  const { db, registry, relay } = options;
  const now = options.now ?? (() => new Date());

  const entry = (
    command: string,
    actor: Actor,
    studioId: string | null,
    outcome: Outcome,
    extra: Partial<queries.audit.AuditEntry> = {},
  ): queries.audit.AuditEntry => ({
    studioId,
    actorType: actor.kind,
    actorId: actorId(actor),
    door: actor.door,
    action: command,
    outcome,
    ...extra,
  });

  /** Records an attempt that did not change anything. Best effort: it must never hide the real error. */
  const recordAttempt = async (
    command: string,
    actor: Actor,
    studioId: string | null,
    outcome: 'denied' | 'failed',
    error: unknown,
    proposalId?: string,
  ): Promise<void> => {
    // A platform entry (no studio) is in nobody's log, so it is always kept.
    if (studioId !== null && !isAudited(actor)) return;
    const detail = isCommandError(error)
      ? { code: error.code, reason: error.reason ?? null }
      : { code: 'unexpected' };
    const row = entry(command, actor, studioId, outcome, { detail, proposalId });
    try {
      await (studioId === null
        ? db.withPlatform((tx) => queries.audit.insertAuditEntry(tx, row))
        : db.withStudio(studioId, (tx) => queries.audit.insertAuditEntry(tx, row)));
    } catch {
      // The attempt is still reported to the caller through the original error.
    }
  };

  /** Runs the handler inside `tx` and checks what it returns. */
  const execute = async (
    tx: StudioTx,
    command: Command,
    input: unknown,
    actor: Actor,
    studioId: string,
    approvalId: string | null = null,
  ): Promise<{
    output: unknown;
    emitted: OutboxEvent[];
    entity?: { type: string; id: string };
  }> => {
    const emitted: OutboxEvent[] = [];
    let entity: { type: string; id: string } | undefined;
    const ctx: CommandContext = {
      studioId,
      actor,
      tx,
      now: now(),
      approvalId,
      async emit<Name extends EventName>(name: Name, data: EventData<Name>) {
        const payload = EVENTS[name].parse(data) as Record<string, string>;
        if (payload.studioId !== undefined && payload.studioId !== studioId) {
          throw new Error(`Event ${name} names another studio.`);
        }
        emitted.push(
          await queries.outbox.insertOutboxEvent(tx, { studioId, eventName: name, payload }),
        );
      },
      entity(type, id) {
        entity = { type, id };
      },
    };
    const output = command.output.safeParse(await command.handler(ctx, input));
    if (!output.success) throw new CommandError('invalid_output', command.name);
    return { output: output.data, emitted, ...(entity === undefined ? {} : { entity }) };
  };

  const propose = async (
    command: Command,
    input: unknown,
    actor: Actor,
    studioId: string,
  ): Promise<ProposalView> => {
    const preview = command.preview;
    if (preview === undefined) throw new CommandError('forbidden', 'no_preview');
    // Stored as plain JSON, so what is hashed now is what will be read back later.
    const stored: unknown = JSON.parse(canonicalJson(input));
    return db.withStudio(studioId, async (tx) => {
      const ctx: CommandContext = {
        studioId,
        actor,
        tx,
        now: now(),
        // Nothing is approved yet: a preview is what a person is asked to approve.
        approvalId: null,
        emit: () => Promise.reject(new Error('A preview only reads.')),
        entity: () => undefined,
      };
      const facts = await preview(ctx, input);
      const row = await queries.proposals.insertProposal(tx, {
        studioId,
        command: command.name,
        input: stored,
        inputHash: proposalHash(studioId, command.name, stored),
        preview: facts,
        requestedByType: actor.kind,
        requestedById: actorId(actor),
        door: actor.door,
        expiresAt: new Date(now().getTime() + command.proposalTtlSeconds * 1000),
      });
      await queries.audit.insertAuditEntry(
        tx,
        entry(command.name, actor, studioId, 'proposed', {
          proposalId: row.id,
          detail: { input: command.redact(input) },
        }),
      );
      return { id: row.id, command: row.command, preview: facts, expiresAt: row.expiresAt };
    });
  };

  const run = async (
    named: Command,
    rawInput: unknown,
    actor: Actor,
  ): Promise<CommandResult<unknown>> => {
    const started = Date.now();
    // What runs is the command the registry holds under this name, never the
    // object the caller passed. So nobody can bring a handler of their own under
    // a registered name, and it does not matter if a bundler has loaded this
    // package twice and the caller holds the other copy.
    const command = registry.get(named.name);
    if (command === undefined) throw new CommandError('unknown_command', named.name);
    const parsed = command.input.safeParse(rawInput);
    if (!parsed.success) {
      throw new CommandError('invalid_input', undefined, issuesOf(parsed.error));
    }
    const input: unknown = parsed.data;

    const creating = command.scope === 'new-studio';
    const decision = decide(command, actor);
    if (decision === 'denied') {
      const error = new CommandError('forbidden');
      await recordAttempt(command.name, actor, creating ? null : actor.studioId, 'denied', error);
      throw error;
    }
    const studioId = creating ? uuidv7(now()) : actor.studioId;
    if (studioId === null || !isUuid(studioId)) throw new CommandError('forbidden', 'no_studio');

    try {
      if (decision === 'propose') {
        return { status: 'proposed', proposal: await propose(command, input, actor, studioId) };
      }
      const done = await db.withStudio(studioId, async (tx) => {
        const executed = await execute(tx, command, input, actor, studioId);
        // Everything but a plain read leaves an entry. The exceptions are a quiet save of
        // work in progress, which the catalogue test lists by name, and a stranger: a
        // visitor's form leaves its enquiry, and a swarm of bots cannot fill the log.
        if (!isPlainRead(command, actor) && !command.quiet && !isAnonymous(actor)) {
          await queries.audit.insertAuditEntry(
            tx,
            entry(command.name, actor, studioId, 'ok', {
              entityType: executed.entity?.type,
              entityId: executed.entity?.id,
              durationMs: Date.now() - started,
              detail: { input: command.redact(input) },
            }),
          );
        }
        return executed;
      });
      await relay.deliver(studioId, done.emitted);
      return { status: 'done', output: done.output };
    } catch (error) {
      // A studio that failed to be created does not exist, so its entry is a platform one.
      await recordAttempt(command.name, actor, creating ? null : studioId, 'failed', error);
      throw error;
    }
  };

  return {
    run: run as Kernel['run'],

    async runByName(name, input, actor) {
      const command = registry.get(name);
      if (command === undefined) throw new CommandError('unknown_command', name);
      return run(command, input, actor);
    },

    async approve(proposalId, actor) {
      const started = Date.now();
      // Only a person, in the app. Never the assistant, an MCP client or a job (non-negotiable 13).
      if (actor.kind !== 'user') throw new CommandError('forbidden', 'approval_needs_a_person');
      const studioId = actor.studioId;
      if (studioId === null) throw new CommandError('forbidden', 'no_studio');
      if (!isUuid(proposalId)) throw new CommandError('not_found', 'proposal');

      // Filled in as the approval advances, so a failure is recorded against the right command.
      const progress = { command: 'proposal.approve', reachedHandler: false };
      try {
        const done = await db.withStudio(studioId, async (tx) => {
          const proposal = await queries.proposals.lockProposal(tx, proposalId);
          if (proposal === undefined) throw new CommandError('not_found', 'proposal');
          progress.command = proposal.command;
          if (proposal.status !== 'pending') throw new CommandError('proposal_not_pending');
          if (proposal.expiresAt.getTime() <= now().getTime()) {
            throw new CommandError('proposal_expired');
          }
          const command = registry.get(proposal.command);
          if (command === undefined) throw new CommandError('unknown_command', proposal.command);
          if (!actorHolds(actor, command.permission)) throw new CommandError('forbidden');
          // What runs must be exactly what was stored and shown.
          if (proposalHash(studioId, command.name, proposal.input) !== proposal.inputHash) {
            throw new CommandError('proposal_input_changed');
          }
          const input = command.input.safeParse(proposal.input);
          if (!input.success) throw new CommandError('proposal_input_changed', 'no_longer_valid');

          progress.reachedHandler = true;
          const executed = await execute(tx, command, input.data, actor, studioId, proposal.id);
          await queries.proposals.decideProposal(tx, proposal.id, {
            status: 'executed',
            decidedBy: actor.userId,
            decidedAt: now(),
          });
          await queries.audit.insertAuditEntry(
            tx,
            entry(command.name, actor, studioId, 'ok', {
              proposalId: proposal.id,
              entityType: executed.entity?.type,
              entityId: executed.entity?.id,
              durationMs: Date.now() - started,
              detail: {
                input: command.redact(input.data),
                requestedBy: { type: proposal.requestedByType, id: proposal.requestedById },
              },
            }),
          );
          return executed;
        });
        await relay.deliver(studioId, done.emitted);
        return { command: progress.command, output: done.output };
      } catch (error) {
        const denied = isCommandError(error, 'forbidden');
        await recordAttempt(
          progress.command,
          actor,
          studioId,
          denied ? 'denied' : 'failed',
          error,
          isCommandError(error, 'not_found') && !progress.reachedHandler ? undefined : proposalId,
        );
        // The command itself refused, so this proposal can never succeed. Close it.
        if (progress.reachedHandler && isCommandError(error)) {
          const reason = error.reason ?? error.code;
          await db
            .withStudio(studioId, (tx) =>
              queries.proposals.decideProposal(tx, proposalId, {
                status: 'failed',
                decidedBy: actor.userId,
                decidedAt: now(),
                failure: reason,
              }),
            )
            .catch(() => false);
        }
        throw error;
      }
    },

    async dismiss(proposalId, actor) {
      if (actor.kind !== 'user') throw new CommandError('forbidden', 'approval_needs_a_person');
      const studioId = actor.studioId;
      if (studioId === null) throw new CommandError('forbidden', 'no_studio');
      if (!isUuid(proposalId)) throw new CommandError('not_found', 'proposal');

      await db.withStudio(studioId, async (tx) => {
        const proposal = await queries.proposals.lockProposal(tx, proposalId);
        if (proposal === undefined) throw new CommandError('not_found', 'proposal');
        if (proposal.status !== 'pending') return;
        const command = registry.get(proposal.command);
        const ownRequest =
          proposal.requestedByType === 'user' && proposal.requestedById === actor.userId;
        const mayDecide = command !== undefined && actorHolds(actor, command.permission);
        if (!ownRequest && !mayDecide) throw new CommandError('forbidden');
        await queries.proposals.decideProposal(tx, proposal.id, {
          status: 'dismissed',
          decidedBy: actor.userId,
          decidedAt: now(),
        });
        await queries.audit.insertAuditEntry(
          tx,
          entry(proposal.command, actor, studioId, 'dismissed', { proposalId: proposal.id }),
        );
      });
    },
  };
}
