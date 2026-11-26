import { and, asc, eq, isNull } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { invitations, members, users, type MemberRole } from '../schema/index.ts';

export type Invitation = typeof invitations.$inferSelect;

export interface MemberRow {
  id: string;
  userId: string;
  role: MemberRole;
  name: string;
  email: string;
  joinedAt: Date;
}

export async function insertMember(
  tx: StudioTx,
  member: { studioId: string; userId: string; role: MemberRole },
): Promise<{ id: string }> {
  const rows = await tx.insert(members).values(member).returning({ id: members.id });
  return rows[0] as { id: string };
}

/** The studio's members with their names. Row-level security shows only this studio's people. */
export function listMembers(tx: StudioTx): Promise<MemberRow[]> {
  return tx
    .select({
      id: members.id,
      userId: members.userId,
      role: members.role,
      name: users.name,
      email: users.email,
      joinedAt: members.createdAt,
    })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .orderBy(asc(members.createdAt));
}

export async function findMemberByEmail(
  tx: StudioTx,
  email: string,
): Promise<MemberRow | undefined> {
  const all = await listMembers(tx);
  return all.find((member) => member.email === email);
}

export async function findMemberByUser(
  tx: StudioTx,
  userId: string,
): Promise<{ id: string; role: MemberRole } | undefined> {
  const rows = await tx
    .select({ id: members.id, role: members.role })
    .from(members)
    .where(eq(members.userId, userId));
  return rows[0];
}

export async function insertInvitation(
  tx: StudioTx,
  invitation: {
    studioId: string;
    email: string;
    role: MemberRole;
    invitedBy: string;
    expiresAt: Date;
  },
): Promise<Invitation> {
  const rows = await tx.insert(invitations).values(invitation).returning();
  return rows[0] as Invitation;
}

export function listInvitations(tx: StudioTx, status: Invitation['status']): Promise<Invitation[]> {
  return tx
    .select()
    .from(invitations)
    .where(eq(invitations.status, status))
    .orderBy(asc(invitations.createdAt));
}

export async function findInvitation(tx: StudioTx, id: string): Promise<Invitation | undefined> {
  const rows = await tx.select().from(invitations).where(eq(invitations.id, id));
  return rows[0];
}

export async function findPendingInvitationByEmail(
  tx: StudioTx,
  email: string,
): Promise<Invitation | undefined> {
  const rows = await tx
    .select()
    .from(invitations)
    .where(and(eq(invitations.email, email), eq(invitations.status, 'pending')));
  return rows[0];
}

/** Each change names the status it expects, so two people acting at once cannot both win. */
async function changeInvitation(
  tx: StudioTx,
  id: string,
  from: Invitation['status'],
  set: Partial<typeof invitations.$inferInsert>,
): Promise<Invitation | undefined> {
  const rows = await tx
    .update(invitations)
    .set(set)
    .where(and(eq(invitations.id, id), eq(invitations.status, from)))
    .returning();
  return rows[0];
}

/**
 * Records that the invitation's email has left. That is a fact whatever became
 * of the invitation since: one that was withdrawn in the moment its email went
 * out has still been emailed, and must not be emailed again when it is put
 * back. The first time stays; recording it again changes nothing.
 */
export async function markInvitationSent(
  tx: StudioTx,
  id: string,
  now: Date,
): Promise<Invitation | undefined> {
  const rows = await tx
    .update(invitations)
    .set({ sentAt: now })
    .where(and(eq(invitations.id, id), isNull(invitations.sentAt)))
    .returning();
  return rows[0] ?? findInvitation(tx, id);
}

export const acceptInvitation = (
  tx: StudioTx,
  id: string,
  userId: string,
  now: Date,
): Promise<Invitation | undefined> =>
  changeInvitation(tx, id, 'pending', { status: 'accepted', acceptedAt: now, acceptedBy: userId });

export const revokeInvitation = (
  tx: StudioTx,
  id: string,
  now: Date,
): Promise<Invitation | undefined> =>
  changeInvitation(tx, id, 'pending', { status: 'revoked', revokedAt: now });

export const restoreInvitation = (tx: StudioTx, id: string): Promise<Invitation | undefined> =>
  changeInvitation(tx, id, 'revoked', { status: 'pending', revokedAt: null });
