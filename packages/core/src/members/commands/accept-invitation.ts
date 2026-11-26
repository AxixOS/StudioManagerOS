import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, type Actor } from '../../kernel/index.ts';
import { invitationState, roleSchema } from '../domain/invitation.ts';

const input = z.strictObject({ invitationId: z.uuid() });

/**
 * An invitation is addressed to one email. Only the person who has proved that
 * address by signing in with it may see or accept it. Anyone else gets the same
 * "not found" as for an invitation that does not exist.
 */
async function ownOpenInvitation(
  tx: StudioTx,
  actor: Actor,
  invitationId: string,
  now: Date,
): Promise<queries.members.Invitation> {
  if (actor.kind !== 'user') throw new CommandError('forbidden', 'needs_a_person');
  const invitation = await queries.members.findInvitation(tx, invitationId);
  if (invitation?.email !== actor.email) throw new CommandError('not_found', 'invitation');
  const state = invitationState(invitation, now);
  if (state !== 'open') throw new CommandError('conflict', `invitation_${state}`);
  return invitation;
}

/** What the invited person sees before accepting. */
export const memberViewInvitation = defineCommand({
  name: 'member.view-invitation',
  summary: 'Show an invitation to the person it was sent to.',
  input,
  output: z.strictObject({
    invitationId: z.uuid(),
    studioName: z.string(),
    role: roleSchema,
    expiresAt: z.iso.datetime(),
  }),
  permission: 'invitations:accept',
  effect: 'read',
  category: 'accounts',
  async handler(ctx, { invitationId }) {
    const invitation = await ownOpenInvitation(ctx.tx, ctx.actor, invitationId, ctx.now);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'invitation');
    return {
      invitationId: invitation.id,
      studioName: studio.name,
      role: invitation.role,
      expiresAt: invitation.expiresAt.toISOString(),
    };
  },
});

export const memberAcceptInvitation = defineCommand({
  name: 'member.accept-invitation',
  summary: 'Join the studio an invitation was sent from.',
  input,
  output: z.strictObject({ studioSlug: z.string(), role: roleSchema }),
  permission: 'invitations:accept',
  effect: 'write',
  category: 'accounts',
  async handler(ctx, { invitationId }) {
    const invitation = await ownOpenInvitation(ctx.tx, ctx.actor, invitationId, ctx.now);
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'needs_a_person');
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'invitation');

    const accepted = await queries.members.acceptInvitation(
      ctx.tx,
      invitation.id,
      ctx.actor.userId,
      ctx.now,
    );
    if (accepted === undefined) throw new CommandError('conflict', 'invitation_accepted');
    if ((await queries.members.findMemberByUser(ctx.tx, ctx.actor.userId)) === undefined) {
      await queries.members.insertMember(ctx.tx, {
        studioId: ctx.studioId,
        userId: ctx.actor.userId,
        role: invitation.role,
      });
    }
    ctx.entity('invitation', invitation.id);
    return { studioSlug: studio.slug, role: invitation.role };
  },
});
