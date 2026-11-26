import { and, eq, gte, sql } from 'drizzle-orm';
import type { PlatformTx } from '../client.ts';
import { signInRequests, users } from '../schema/index.ts';

export type SignInRequest = typeof signInRequests.$inferSelect;

export async function insertSignInRequest(
  tx: PlatformTx,
  request: { email: string; locale: string; redirectTo: string | null },
): Promise<SignInRequest> {
  const rows = await tx.insert(signInRequests).values(request).returning();
  return rows[0] as SignInRequest;
}

/** How many links this address asked for since `since`. The basis of the per-address limit. */
export async function countSignInRequests(
  tx: PlatformTx,
  email: string,
  since: Date,
): Promise<number> {
  const rows = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(signInRequests)
    .where(and(eq(signInRequests.email, email), gte(signInRequests.createdAt, since)));
  return rows[0]?.total ?? 0;
}

export async function findSignInRequest(
  tx: PlatformTx,
  id: string,
): Promise<SignInRequest | undefined> {
  const rows = await tx.select().from(signInRequests).where(eq(signInRequests.id, id));
  return rows[0];
}

export async function markSignInRequestSent(tx: PlatformTx, id: string, now: Date): Promise<void> {
  await tx.update(signInRequests).set({ sentAt: now }).where(eq(signInRequests.id, id));
}

export interface Person {
  id: string;
  name: string;
  email: string;
}

export async function findPersonByEmail(
  tx: PlatformTx,
  email: string,
): Promise<Person | undefined> {
  const rows = await tx
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(eq(users.email, email));
  return rows[0];
}

/** For seeds and tests: an account that has already proved its address. */
export async function insertVerifiedPerson(
  tx: PlatformTx,
  person: { id?: string; name: string; email: string },
): Promise<Person> {
  const rows = await tx
    .insert(users)
    .values({ ...person, emailVerified: true })
    .returning({ id: users.id, name: users.name, email: users.email });
  return rows[0] as Person;
}
