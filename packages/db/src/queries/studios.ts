import { eq } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { domains, studios } from '../schema/index.ts';

export type Studio = typeof studios.$inferSelect;

export interface NewStudio {
  id: string;
  slug: string;
  name: string;
  defaultLocale: string;
  timeZone: string;
  currency: string;
}

export async function insertStudio(tx: StudioTx, studio: NewStudio): Promise<Studio> {
  const rows = await tx.insert(studios).values(studio).returning();
  return rows[0] as Studio;
}

/** The studio this transaction belongs to. */
export async function currentStudio(tx: StudioTx, studioId: string): Promise<Studio | undefined> {
  const rows = await tx.select().from(studios).where(eq(studios.id, studioId));
  return rows[0];
}

export interface StudioProfile {
  name: string;
  defaultLocale: string;
  timeZone: string;
  currency: string;
}

export async function updateStudioProfile(
  tx: StudioTx,
  studioId: string,
  profile: StudioProfile,
  now: Date,
): Promise<Studio | undefined> {
  // Named one by one: the application role may update these columns and no others.
  const { name, defaultLocale, timeZone, currency } = profile;
  const rows = await tx
    .update(studios)
    .set({ name, defaultLocale, timeZone, currency, updatedAt: now })
    .where(eq(studios.id, studioId))
    .returning();
  return rows[0];
}

export async function insertPrimarySubdomain(
  tx: StudioTx,
  input: { studioId: string; host: string; now: Date },
): Promise<void> {
  await tx.insert(domains).values({
    studioId: input.studioId,
    host: input.host,
    kind: 'subdomain',
    isPrimary: true,
    // A subdomain of the platform's own sites domain needs no DNS proof.
    verifiedAt: input.now,
  });
}
