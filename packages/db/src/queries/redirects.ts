/**
 * Addresses that lead somewhere else on the same site (ADR 0038). Every
 * function takes the studio's transaction; the one lookup that is asked before
 * a studio is known is `Database.redirectFor`, and it answers one address only.
 */
import { and, asc, eq, ne } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { redirects } from '../schema/index.ts';

export type Redirect = typeof redirects.$inferSelect;
export type RedirectReason = 'moved' | 'added' | 'imported';

export function listRedirects(tx: StudioTx): Promise<Redirect[]> {
  return tx.select().from(redirects).orderBy(asc(redirects.fromPath));
}

export async function findRedirect(tx: StudioTx, id: string): Promise<Redirect | undefined> {
  const rows = await tx.select().from(redirects).where(eq(redirects.id, id));
  return rows[0];
}

export async function findRedirectFrom(
  tx: StudioTx,
  fromPath: string,
): Promise<Redirect | undefined> {
  const rows = await tx.select().from(redirects).where(eq(redirects.fromPath, fromPath));
  return rows[0];
}

export interface NewRedirect {
  studioId: string;
  fromPath: string;
  toPath: string;
  reason: RedirectReason;
  createdByType: string;
  createdById: string;
}

/** Adds a redirect. An address that already leads somewhere raises a unique violation. */
export async function insertRedirect(tx: StudioTx, redirect: NewRedirect): Promise<Redirect> {
  const rows = await tx.insert(redirects).values(redirect).returning();
  return rows[0] as Redirect;
}

/** Adds a redirect, or changes where an address leads if it led somewhere already. */
export async function putRedirect(tx: StudioTx, redirect: NewRedirect): Promise<Redirect> {
  const rows = await tx
    .insert(redirects)
    .values(redirect)
    .onConflictDoUpdate({
      target: [redirects.studioId, redirects.fromPath],
      set: { toPath: redirect.toPath },
    })
    .returning();
  return rows[0] as Redirect;
}

export async function deleteRedirect(tx: StudioTx, id: string): Promise<Redirect | undefined> {
  const rows = await tx.delete(redirects).where(eq(redirects.id, id)).returning();
  return rows[0];
}

/** Takes away the redirect from an address, when a page is about to answer there itself. */
export async function deleteRedirectFrom(
  tx: StudioTx,
  fromPath: string,
): Promise<Redirect | undefined> {
  const rows = await tx.delete(redirects).where(eq(redirects.fromPath, fromPath)).returning();
  return rows[0];
}

/**
 * A page moved from `oldPath` to `newPath`. Every address that led to the old
 * one leads to the new one directly, so no visitor is sent on twice. Answers
 * how many were changed.
 */
export async function retargetRedirects(
  tx: StudioTx,
  oldPath: string,
  newPath: string,
): Promise<number> {
  const rows = await tx
    .update(redirects)
    .set({ toPath: newPath })
    // An address never redirects to itself: the one from the new address is deleted by the caller.
    .where(and(eq(redirects.toPath, oldPath), ne(redirects.fromPath, newPath)))
    .returning({ id: redirects.id });
  return rows.length;
}

/** The redirects that lead to an address, for saying what taking a page offline would break. */
export function listRedirectsTo(tx: StudioTx, toPath: string): Promise<Redirect[]> {
  return tx.select().from(redirects).where(eq(redirects.toPath, toPath));
}
