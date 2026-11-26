import { queries } from '@studio/db';
import { z } from 'zod';
import { defineCommand } from '../../kernel/index.ts';
import { invitationDto, roleSchema, toInvitationDto } from '../domain/invitation.ts';

const memberDto = z.strictObject({
  id: z.uuid(),
  userId: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: roleSchema,
  joinedAt: z.iso.datetime(),
});

export const memberList = defineCommand({
  name: 'member.list',
  summary: 'List the people who work for the studio and the invitations still open.',
  input: z.strictObject({}),
  output: z.strictObject({ members: z.array(memberDto), invitations: z.array(invitationDto) }),
  permission: 'members:read',
  effect: 'read',
  category: 'accounts',
  async handler(ctx) {
    const members = await queries.members.listMembers(ctx.tx);
    const pending = await queries.members.listInvitations(ctx.tx, 'pending');
    return {
      members: members.map((member) => ({
        id: member.id,
        userId: member.userId,
        name: member.name,
        email: member.email,
        role: member.role,
        joinedAt: member.joinedAt.toISOString(),
      })),
      invitations: pending.map((invitation) => toInvitationDto(invitation, ctx.now)),
    };
  },
});
