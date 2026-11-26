/** Rules for inviting a colleague. Pure: no database, no clock of its own. */
import { z } from 'zod';
import { MEMBER_ROLES } from '../../auth/permissions.ts';

export const INVITATION_DAYS = 7;

/** Addresses are compared in lower case everywhere, so they are stored that way. */
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const roleSchema = z.enum(MEMBER_ROLES);

export function invitationExpiry(now: Date): Date {
  return new Date(now.getTime() + INVITATION_DAYS * 24 * 60 * 60 * 1000);
}

export type InvitationState = 'open' | 'expired' | 'accepted' | 'revoked';

export function invitationState(
  invitation: { status: 'pending' | 'accepted' | 'revoked'; expiresAt: Date },
  now: Date,
): InvitationState {
  if (invitation.status !== 'pending') return invitation.status;
  return invitation.expiresAt.getTime() <= now.getTime() ? 'expired' : 'open';
}

export const invitationDto = z.strictObject({
  id: z.uuid(),
  email: z.email(),
  role: roleSchema,
  state: z.enum(['open', 'expired', 'accepted', 'revoked']),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  /** When the email left, or `null` while it is still on its way. */
  sentAt: z.iso.datetime().nullable(),
});

export type InvitationDto = z.infer<typeof invitationDto>;

export function toInvitationDto(
  invitation: {
    id: string;
    email: string;
    role: (typeof MEMBER_ROLES)[number];
    status: 'pending' | 'accepted' | 'revoked';
    createdAt: Date;
    expiresAt: Date;
    sentAt: Date | null;
  },
  now: Date,
): InvitationDto {
  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    state: invitationState(invitation, now),
    createdAt: invitation.createdAt.toISOString(),
    expiresAt: invitation.expiresAt.toISOString(),
    sentAt: invitation.sentAt?.toISOString() ?? null,
  };
}
