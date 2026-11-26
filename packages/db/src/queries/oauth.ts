/**
 * The studio a person chose for an MCP client while signing in (ADR 0057).
 * Platform queries: the auth code runs them, outside any studio's context.
 */
import { eq } from 'drizzle-orm';
import type { PlatformTx } from '../client.ts';
import { oauthStudioChoices } from '../schema/index.ts';

export type StudioChoice = typeof oauthStudioChoices.$inferSelect;

export async function findStudioChoice(
  tx: PlatformTx,
  sessionId: string,
): Promise<StudioChoice | undefined> {
  const rows = await tx
    .select()
    .from(oauthStudioChoices)
    .where(eq(oauthStudioChoices.sessionId, sessionId))
    .limit(1);
  return rows[0];
}

/** Keeps the person's choice for this sign-in session; choosing again replaces it. */
export async function saveStudioChoice(
  tx: PlatformTx,
  choice: { sessionId: string; userId: string; chosenStudioId: string; now: Date },
): Promise<void> {
  const { now, ...values } = choice;
  await tx
    .insert(oauthStudioChoices)
    .values({ ...values, chosenAt: now })
    .onConflictDoUpdate({
      target: oauthStudioChoices.sessionId,
      set: { chosenStudioId: values.chosenStudioId, userId: values.userId, chosenAt: now },
    });
}
