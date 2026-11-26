/**
 * Who is making this request. Every page and every server action of the admin
 * starts with one of these guards (ADR 0006); a repository test checks that no
 * server action forgets.
 */
import type { UserActor } from '@studio/core/kernel';
import type { Membership } from '@studio/db';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { getAuth } from './auth.ts';
import { getDatabase } from './database.ts';

export interface SignedInPerson {
  id: string;
  email: string;
  name: string;
}

/** The signed-in person, or `null`. Looked up once per request. */
export const currentPerson = cache(async (): Promise<SignedInPerson | null> => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (session === null) return null;
  const { id, email, name } = session.user;
  return { id, email, name };
});

/** The studios this person works for. Looked up once per request. */
export const membershipsOf = cache((userId: string): Promise<Membership[]> =>
  getDatabase().membershipsOf(userId),
);

/** Sends an anonymous visitor to sign in, and brings them back to `returnTo` afterwards. */
export async function requireUser(returnTo: string): Promise<SignedInPerson> {
  const person = await currentPerson();
  if (person === null) redirect(`/sign-in?redirectTo=${encodeURIComponent(returnTo)}`);
  return person;
}

export interface StudioAccess {
  person: SignedInPerson;
  membership: Membership;
  memberships: Membership[];
  /** What the command layer needs to know about who is acting. */
  actor: UserActor;
}

/**
 * Resolves the studio named in the address for the signed-in person. Someone
 * who is not a member gets the same "not found" as for a studio that does not
 * exist, so the address of a studio reveals nothing.
 */
export async function requireMember(slug: string): Promise<StudioAccess> {
  const person = await requireUser(`/studio/${slug}`);
  const memberships = await membershipsOf(person.id);
  const membership = memberships.find((candidate) => candidate.slug === slug);
  if (membership === undefined) notFound();
  return {
    person,
    membership,
    memberships,
    actor: {
      kind: 'user',
      door: 'ui',
      userId: person.id,
      email: person.email,
      studioId: membership.studioId,
      role: membership.role,
    },
  };
}

/** A signed-in person acting where they are not a member: creating a studio, or answering an invitation. */
export function actorOutside(person: SignedInPerson, studioId: string | null): UserActor {
  return {
    kind: 'user',
    door: 'ui',
    userId: person.id,
    email: person.email,
    studioId,
    role: null,
  };
}
