import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { leadSources, services, type ServicePriceKind } from '../schema/index.ts';

export type Service = typeof services.$inferSelect;
export type LeadSource = typeof leadSources.$inferSelect;

/** A price is whole or absent: a kind, an amount in minor units and a currency, or `null`. */
export interface ServicePrice {
  kind: ServicePriceKind;
  amountMinor: number;
  currency: string;
}

const priceColumns = (price: ServicePrice | null) =>
  price === null
    ? { priceKind: null, amountMinor: null, currency: null }
    : { priceKind: price.kind, amountMinor: price.amountMinor, currency: price.currency };

/** What the studio offers, in its own order. */
export async function listServices(tx: StudioTx): Promise<Service[]> {
  return tx
    .select()
    .from(services)
    .where(isNull(services.deletedAt))
    .orderBy(asc(services.position), asc(services.id));
}

/** What the studio removed and can still put back, most recently removed first. */
export async function listRemovedServices(tx: StudioTx, limit: number): Promise<Service[]> {
  return tx
    .select()
    .from(services)
    .where(isNotNull(services.deletedAt))
    .orderBy(desc(services.deletedAt))
    .limit(limit);
}

export async function findService(tx: StudioTx, serviceId: string): Promise<Service | undefined> {
  const rows = await tx.select().from(services).where(eq(services.id, serviceId));
  return rows[0];
}

export interface NewService {
  studioId: string;
  name: string;
  description: string | null;
  price: ServicePrice | null;
  createdByType: string;
  createdById: string;
  now: Date;
}

/** Adds a service at the end of the list. */
export async function insertService(tx: StudioTx, service: NewService): Promise<Service> {
  const { price, now, ...values } = service;
  const rows = await tx
    .insert(services)
    .values({
      ...values,
      ...priceColumns(price),
      position: sql<number>`(select coalesce(max(s.position), 0) + 1 from services s where s.studio_id = ${service.studioId})`,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return rows[0] as Service;
}

export async function updateService(
  tx: StudioTx,
  serviceId: string,
  change: { name: string; description: string | null; price: ServicePrice | null },
  now: Date,
): Promise<Service | undefined> {
  const rows = await tx
    .update(services)
    .set({
      name: change.name,
      description: change.description,
      ...priceColumns(change.price),
      updatedAt: now,
    })
    .where(and(eq(services.id, serviceId), isNull(services.deletedAt)))
    .returning();
  return rows[0];
}

export async function removeService(
  tx: StudioTx,
  serviceId: string,
  now: Date,
): Promise<Service | undefined> {
  const rows = await tx
    .update(services)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(services.id, serviceId), isNull(services.deletedAt)))
    .returning();
  return rows[0];
}

export async function restoreService(
  tx: StudioTx,
  serviceId: string,
  now: Date,
): Promise<Service | undefined> {
  const rows = await tx
    .update(services)
    .set({ deletedAt: null, updatedAt: now })
    .where(and(eq(services.id, serviceId), isNotNull(services.deletedAt)))
    .returning();
  return rows[0];
}

export async function listLeadSources(tx: StudioTx): Promise<LeadSource[]> {
  return tx
    .select()
    .from(leadSources)
    .where(isNull(leadSources.deletedAt))
    .orderBy(asc(leadSources.position), asc(leadSources.id));
}

/**
 * Adds a lead source at the end of the list, unless the studio already has one
 * of that name. Returns the new row, or nothing if it was there.
 */
export async function insertLeadSource(
  tx: StudioTx,
  source: { studioId: string; name: string; now: Date },
): Promise<LeadSource | undefined> {
  const rows = await tx
    .insert(leadSources)
    .values({
      studioId: source.studioId,
      name: source.name,
      position: sql<number>`(select coalesce(max(l.position), 0) + 1 from lead_sources l where l.studio_id = ${source.studioId})`,
      createdAt: source.now,
    })
    .onConflictDoNothing()
    .returning();
  return rows[0];
}

/** Every lead source the studio ever had, removed ones too: enquiries and clients keep naming theirs. */
export async function allLeadSources(tx: StudioTx): Promise<LeadSource[]> {
  return tx.select().from(leadSources).orderBy(asc(leadSources.position), asc(leadSources.id));
}

/** Gives a source in use another name. A name another source has is refused by the database. */
export async function renameLeadSource(
  tx: StudioTx,
  sourceId: string,
  name: string,
): Promise<LeadSource | undefined> {
  const rows = await tx
    .update(leadSources)
    .set({ name })
    .where(and(eq(leadSources.id, sourceId), isNull(leadSources.deletedAt)))
    .returning();
  return rows[0];
}

/** Takes a source off the list, or puts it back. */
export async function setLeadSourceRemoved(
  tx: StudioTx,
  sourceId: string,
  removed: boolean,
  now: Date,
): Promise<LeadSource | undefined> {
  const rows = await tx
    .update(leadSources)
    .set({ deletedAt: removed ? now : null })
    .where(
      and(
        eq(leadSources.id, sourceId),
        removed ? isNull(leadSources.deletedAt) : isNotNull(leadSources.deletedAt),
      ),
    )
    .returning();
  return rows[0];
}
