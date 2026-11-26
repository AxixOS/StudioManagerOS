/**
 * The two commands the jobs app uses to deliver an approved invitation
 * (ADR 0007: commands write facts, jobs act on them). Only the `jobs` system
 * actor holds `invitations:deliver`.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { invitationState, roleSchema } from '../domain/invitation.ts';

const input = z.strictObject({ invitationId: z.uuid() });

/** Everything the invitation email needs, loaded inside the studio's context. */
export const memberInvitationEmail = defineCommand({
  name: 'member.invitation-email',
  summary: 'Load what the invitation email needs.',
  input,
  output: z.strictObject({
    invitationId: z.uuid(),
    studioId: z.uuid(),
    to: z.email(),
    role: roleSchema,
    studioName: z.string(),
    inviterName: z.string(),
    locale: localeSchema,
    /** The time zone of the studio, so dates in the email read as the studio would write them. */
    timeZone: z.string(),
    expiresAt: z.iso.datetime(),
    /** `false` when there is nothing to send any more: already sent, revoked, accepted or expired. */
    deliverable: z.boolean(),
  }),
  permission: 'invitations:deliver',
  effect: 'read',
  category: 'accounts',
  async handler(ctx, { invitationId }) {
    const invitation = await queries.members.findInvitation(ctx.tx, invitationId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (invitation === undefined || studio === undefined) {
      throw new CommandError('not_found', 'invitation');
    }
    const team = await queries.members.listMembers(ctx.tx);
    const inviter = team.find((member) => member.userId === invitation.invitedBy);
    return {
      invitationId: invitation.id,
      studioId: studio.id,
      to: invitation.email,
      role: invitation.role,
      studioName: studio.name,
      inviterName: inviter?.name ?? '',
      locale: localeSchema.catch('en').parse(studio.defaultLocale),
      timeZone: studio.timeZone,
      expiresAt: invitation.expiresAt.toISOString(),
      deliverable: invitation.sentAt === null && invitationState(invitation, ctx.now) === 'open',
    };
  },
});

export const memberMarkInvitationSent = defineCommand({
  name: 'member.mark-invitation-sent',
  summary: 'Record that the invitation email has left.',
  input,
  output: z.strictObject({ invitationId: z.uuid() }),
  permission: 'invitations:deliver',
  effect: 'write',
  category: 'accounts',
  async handler(ctx, { invitationId }) {
    const marked = await queries.members.markInvitationSent(ctx.tx, invitationId, ctx.now);
    if (marked === undefined) throw new CommandError('not_found', 'invitation');
    ctx.entity('invitation', marked.id);
    return { invitationId: marked.id };
  },
});
