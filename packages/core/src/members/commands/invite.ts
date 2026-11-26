import { isUniqueViolation, queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import {
  emailSchema,
  INVITATION_DAYS,
  invitationDto,
  invitationExpiry,
  roleSchema,
  toInvitationDto,
} from '../domain/invitation.ts';

/** Refuses an invitation that could never be accepted, before anyone is asked to approve it. */
async function assertInvitable(tx: StudioTx, email: string): Promise<void> {
  if ((await queries.members.findMemberByEmail(tx, email)) !== undefined) {
    throw new CommandError('conflict', 'already_member');
  }
  if ((await queries.members.findPendingInvitationByEmail(tx, email)) !== undefined) {
    throw new CommandError('conflict', 'already_invited');
  }
}

/**
 * Invites a colleague by email. It sends, so it never runs on its own: the call
 * returns a proposal, and a person approves exactly this address and role.
 */
export const memberInvite = defineCommand({
  name: 'member.invite',
  summary: 'Invite a colleague to the studio by email.',
  input: z.strictObject({ email: emailSchema, role: roleSchema }),
  output: invitationDto,
  permission: 'members:invite',
  effect: 'send',
  // Who has access to a studio is account administration: never reachable from an AI door.
  category: 'accounts',
  async preview(ctx, input) {
    await assertInvitable(ctx.tx, input.email);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    return {
      facts: [
        { key: 'recipient', value: input.email },
        { key: 'role', value: input.role },
        { key: 'studio', value: studio?.name ?? '' },
        { key: 'validDays', value: String(INVITATION_DAYS) },
      ],
    };
  },
  async handler(ctx, input) {
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'needs_a_person');
    // Checked again: the studio may have changed between the preview and the approval.
    await assertInvitable(ctx.tx, input.email);
    try {
      const invitation = await queries.members.insertInvitation(ctx.tx, {
        studioId: ctx.studioId,
        email: input.email,
        role: input.role,
        invitedBy: ctx.actor.userId,
        expiresAt: invitationExpiry(ctx.now),
      });
      await ctx.emit('member/invitation.created', {
        studioId: ctx.studioId,
        invitationId: invitation.id,
      });
      ctx.entity('invitation', invitation.id);
      return toInvitationDto(invitation, ctx.now);
    } catch (error) {
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'already_invited');
      throw error;
    }
  },
});
