/**
 * What waits for a person (ADR 0057): the proposals of the studio that are
 * still pending and not expired, from every door — the admin, the assistant,
 * an MCP client. Each says whether this person may decide it, which is
 * whether their role holds the permission of the command it would run.
 * Deciding stays where it is: `kernel.approve`, in the app, by a person.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import type { Permission } from '../../auth/permissions.ts';
import { actorHolds, defineCommand } from '../../kernel/index.ts';

const fact = z.strictObject({ key: z.string(), value: z.string() });

/** The permission a command needs, by its name; `undefined` for a command the registry no longer knows. */
export type PermissionOf = (command: string) => Permission | undefined;

export function proposalWaitingCommand(permissionOf: PermissionOf) {
  return defineCommand({
    name: 'proposal.waiting',
    summary:
      'List the proposals waiting for a person: what would run, its facts, where it was asked for, and until when.',
    input: z.strictObject({}),
    output: z.array(
      z.strictObject({
        id: z.uuid(),
        command: z.string(),
        door: z.string(),
        requestedByType: z.string(),
        facts: z.array(fact),
        createdAt: z.iso.datetime(),
        expiresAt: z.iso.datetime(),
        mayDecide: z.boolean(),
      }),
    ),
    permission: 'studio:read',
    effect: 'read',
    async handler(ctx) {
      const waiting = await queries.proposals.listPendingProposals(ctx.tx, ctx.now);
      return waiting.map((proposal) => {
        const needs = permissionOf(proposal.command);
        return {
          id: proposal.id,
          command: proposal.command,
          door: proposal.door,
          requestedByType: proposal.requestedByType,
          facts: (proposal.preview as { facts?: z.infer<typeof fact>[] }).facts ?? [],
          createdAt: proposal.createdAt.toISOString(),
          expiresAt: proposal.expiresAt.toISOString(),
          mayDecide: needs !== undefined && actorHolds(ctx.actor, needs),
        };
      });
    },
  });
}
