import { isUniqueViolation, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { invitationDto, invitationState, toInvitationDto } from '../domain/invitation.ts';

const input = z.strictObject({ invitationId: z.uuid() });

/**
 * Withdraws an open invitation. It can be taken back with `member.restore-invitation`,
 * so it is an ordinary change with an Undo, not a deletion (ADR 0018).
 */
export const memberRevokeInvitation = defineCommand({
  name: 'member.revoke-invitation',
  summary: 'Withdraw an invitation that has not been accepted yet.',
  input,
  output: invitationDto,
  permission: 'members:manage',
  effect: 'write',
  category: 'accounts',
  async handler(ctx, { invitationId }) {
    const revoked = await queries.members.revokeInvitation(ctx.tx, invitationId, ctx.now);
    if (revoked === undefined) throw new CommandError('not_found', 'invitation');
    ctx.entity('invitation', revoked.id);
    return toInvitationDto(revoked, ctx.now);
  },
});

/**
 * The Undo of `member.revoke-invitation`. The link in the original email works
 * again, so nothing is sent a second time. Only if the invitation was withdrawn
 * before its email went out is the email queued now: the person approved that
 * send, and without it nobody would ever hear of the invitation.
 */
export const memberRestoreInvitation = defineCommand({
  name: 'member.restore-invitation',
  summary: 'Take back the withdrawal of an invitation.',
  input,
  output: invitationDto,
  permission: 'members:manage',
  effect: 'write',
  category: 'accounts',
  async handler(ctx, { invitationId }) {
    const current = await queries.members.findInvitation(ctx.tx, invitationId);
    if (current?.status !== 'revoked') throw new CommandError('not_found', 'invitation');
    if (invitationState({ ...current, status: 'pending' }, ctx.now) === 'expired') {
      throw new CommandError('conflict', 'invitation_expired');
    }
    try {
      const restored = await queries.members.restoreInvitation(ctx.tx, invitationId);
      if (restored === undefined) throw new CommandError('not_found', 'invitation');
      if (restored.sentAt === null) {
        await ctx.emit('member/invitation.restored', {
          studioId: ctx.studioId,
          invitationId: restored.id,
        });
      }
      ctx.entity('invitation', restored.id);
      return toInvitationDto(restored, ctx.now);
    } catch (error) {
      // Someone invited the same address again in the meantime.
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'already_invited');
      throw error;
    }
  },
});
