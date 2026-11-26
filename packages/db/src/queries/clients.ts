import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { clientImports, clientMerges, clients, companies, leads } from '../schema/index.ts';

export type Client = typeof clients.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type ClientMerge = typeof clientMerges.$inferSelect;
export type ClientImport = typeof clientImports.$inferSelect;

/** What a person can write about a client. The keys are made by the command layer. */
export interface ClientFields {
  firstName: string;
  lastName: string;
  email: string | null;
  emailKey: string | null;
  phone: string | null;
  phoneKey: string | null;
  street: string | null;
  postcode: string | null;
  city: string | null;
  country: string | null;
  companyId: string | null;
  leadSourceId: string | null;
  notes: string | null;
}

export interface CompanyFields {
  name: string;
  vatId: string | null;
  email: string | null;
  phone: string | null;
  street: string | null;
  postcode: string | null;
  city: string | null;
  country: string | null;
  notes: string | null;
}

/** A client that is in the studio's lists: not removed, not merged into another. */
const listed = and(isNull(clients.deletedAt), isNull(clients.mergedIntoId));

// ── Companies ───────────────────────────────────────────────────────────────

export async function insertCompany(
  tx: StudioTx,
  company: CompanyFields & { studioId: string; now: Date },
): Promise<Company> {
  const { now, ...values } = company;
  const rows = await tx
    .insert(companies)
    .values({ ...values, createdAt: now, updatedAt: now })
    .returning();
  return rows[0] as Company;
}

export async function updateCompany(
  tx: StudioTx,
  companyId: string,
  change: CompanyFields,
  now: Date,
): Promise<Company | undefined> {
  const rows = await tx
    .update(companies)
    .set({ ...change, updatedAt: now })
    .where(and(eq(companies.id, companyId), isNull(companies.deletedAt)))
    .returning();
  return rows[0];
}

export async function findCompany(tx: StudioTx, companyId: string): Promise<Company | undefined> {
  const rows = await tx.select().from(companies).where(eq(companies.id, companyId));
  return rows[0];
}

/** A company of exactly this name, whatever its capitals and surrounding spaces. */
export async function findCompanyByName(tx: StudioTx, name: string): Promise<Company | undefined> {
  const rows = await tx
    .select()
    .from(companies)
    .where(and(isNull(companies.deletedAt), sql`lower(${companies.name}) = lower(btrim(${name}))`))
    .orderBy(asc(companies.createdAt))
    .limit(1);
  return rows[0];
}

/** The studio's companies by name, each with how many of its clients belong to it. */
export async function listCompanies(tx: StudioTx): Promise<(Company & { people: number })[]> {
  const rows = await tx
    .select({
      company: companies,
      // Written out in full: the ORM names a column without its table here, and inside the
      // subquery a bare `id` would be the client's own.
      people: sql<number>`(select count(*)::int from clients c where c.company_id = companies.id and c.deleted_at is null and c.merged_into_id is null)`,
    })
    .from(companies)
    .where(isNull(companies.deletedAt))
    .orderBy(asc(sql`lower(${companies.name})`));
  return rows.map(({ company, people }) => ({ ...company, people }));
}

export async function setCompanyRemoved(
  tx: StudioTx,
  companyId: string,
  removed: boolean,
  now: Date,
): Promise<Company | undefined> {
  const rows = await tx
    .update(companies)
    .set({ deletedAt: removed ? now : null, updatedAt: now })
    .where(
      and(
        eq(companies.id, companyId),
        removed ? isNull(companies.deletedAt) : isNotNull(companies.deletedAt),
      ),
    )
    .returning();
  return rows[0];
}

// ── Clients ─────────────────────────────────────────────────────────────────

export async function insertClient(
  tx: StudioTx,
  client: ClientFields & {
    studioId: string;
    createdByType: string;
    createdById: string;
    importId?: string | null;
    now: Date;
  },
): Promise<Client> {
  const { now, ...values } = client;
  const rows = await tx
    .insert(clients)
    .values({ ...values, createdAt: now, updatedAt: now })
    .returning();
  return rows[0] as Client;
}

export async function insertClients(
  tx: StudioTx,
  rows: (ClientFields & {
    studioId: string;
    createdByType: string;
    createdById: string;
    importId: string;
    now: Date;
  })[],
): Promise<Client[]> {
  if (rows.length === 0) return [];
  return tx
    .insert(clients)
    .values(rows.map(({ now, ...values }) => ({ ...values, createdAt: now, updatedAt: now })))
    .returning();
}

export async function updateClient(
  tx: StudioTx,
  clientId: string,
  change: Partial<ClientFields> & { status?: 'active' | 'inactive' },
  now: Date,
): Promise<Client | undefined> {
  const rows = await tx
    .update(clients)
    .set({ ...change, updatedAt: now })
    .where(and(eq(clients.id, clientId), listed))
    .returning();
  return rows[0];
}

export async function findClient(tx: StudioTx, clientId: string): Promise<Client | undefined> {
  const rows = await tx.select().from(clients).where(eq(clients.id, clientId));
  return rows[0];
}

/** The listed client with this address, written one way; the oldest if there are several. */
export async function findClientByEmailKey(
  tx: StudioTx,
  emailKey: string,
): Promise<Client | undefined> {
  const rows = await tx
    .select()
    .from(clients)
    .where(and(listed, eq(clients.emailKey, emailKey)))
    .orderBy(asc(clients.createdAt))
    .limit(1);
  return rows[0];
}

/** The studio's clients, newest first, optionally only those a search finds. */
export async function listClients(
  tx: StudioTx,
  options: { search?: string; companyId?: string; limit: number },
): Promise<Client[]> {
  const term = options.search?.trim();
  const pattern =
    term === undefined || term === '' ? undefined : `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  return tx
    .select()
    .from(clients)
    .where(
      and(
        listed,
        options.companyId === undefined ? undefined : eq(clients.companyId, options.companyId),
        pattern === undefined
          ? undefined
          : or(
              ilike(sql`${clients.firstName} || ' ' || ${clients.lastName}`, pattern),
              ilike(clients.email, pattern),
              ilike(clients.phone, pattern),
              ilike(clients.city, pattern),
            ),
      ),
    )
    .orderBy(desc(clients.createdAt), desc(clients.id))
    .limit(options.limit);
}

/** Every listed client, for finding duplicates. A studio has hundreds, not millions. */
export async function listAllClients(tx: StudioTx): Promise<Client[]> {
  return tx.select().from(clients).where(listed).orderBy(asc(clients.createdAt));
}

/** What the studio removed and can still put back, most recently removed first. */
export async function listRemovedClients(tx: StudioTx, limit: number): Promise<Client[]> {
  return tx
    .select()
    .from(clients)
    .where(and(isNotNull(clients.deletedAt), isNull(clients.mergedIntoId)))
    .orderBy(desc(clients.deletedAt))
    .limit(limit);
}

export async function setClientRemoved(
  tx: StudioTx,
  clientId: string,
  removed: boolean,
  now: Date,
): Promise<Client | undefined> {
  const rows = await tx
    .update(clients)
    .set({ deletedAt: removed ? now : null, updatedAt: now })
    .where(
      and(
        eq(clients.id, clientId),
        isNull(clients.mergedIntoId),
        removed ? isNull(clients.deletedAt) : isNotNull(clients.deletedAt),
      ),
    )
    .returning();
  return rows[0];
}

// ── Merging ─────────────────────────────────────────────────────────────────

/** Takes a client out of the lists because it was merged into another, or puts it back. */
export async function setMergedInto(
  tx: StudioTx,
  clientId: string,
  survivorId: string | null,
  now: Date,
): Promise<void> {
  await tx
    .update(clients)
    .set({ mergedIntoId: survivorId, updatedAt: now })
    .where(eq(clients.id, clientId));
}

/** Writes the survivor's fields back exactly as a merge found them. */
export async function restoreClientFields(
  tx: StudioTx,
  clientId: string,
  fields: ClientFields,
  now: Date,
): Promise<void> {
  await tx
    .update(clients)
    .set({ ...fields, updatedAt: now })
    .where(eq(clients.id, clientId));
}

export async function insertMerge(
  tx: StudioTx,
  merge: {
    studioId: string;
    survivorId: string;
    mergedId: string;
    survivorBefore: ClientFields;
    moved: Record<string, string[]>;
    mergedByType: string;
    mergedById: string;
    now: Date;
  },
): Promise<ClientMerge> {
  const { now, ...values } = merge;
  const rows = await tx
    .insert(clientMerges)
    .values({ ...values, mergedAt: now })
    .returning();
  return rows[0] as ClientMerge;
}

/** A merge that was not undone, locked for the undo. */
export async function lockOpenMerge(
  tx: StudioTx,
  mergeId: string,
): Promise<ClientMerge | undefined> {
  const rows = await tx
    .select()
    .from(clientMerges)
    .where(and(eq(clientMerges.id, mergeId), isNull(clientMerges.undoneAt)))
    .for('update');
  return rows[0];
}

/** Merges into this client after the given one, that are still in force. */
export async function laterOpenMerges(tx: StudioTx, merge: ClientMerge): Promise<ClientMerge[]> {
  return tx
    .select()
    .from(clientMerges)
    .where(
      and(
        isNull(clientMerges.undoneAt),
        or(
          eq(clientMerges.survivorId, merge.survivorId),
          eq(clientMerges.mergedId, merge.survivorId),
        ),
        ne(clientMerges.id, merge.id),
        sql`${clientMerges.mergedAt} >= ${merge.mergedAt}`,
      ),
    );
}

export async function markMergeUndone(tx: StudioTx, mergeId: string, now: Date): Promise<void> {
  await tx.update(clientMerges).set({ undoneAt: now }).where(eq(clientMerges.id, mergeId));
}

// ── Importing ───────────────────────────────────────────────────────────────

export async function insertImport(
  tx: StudioTx,
  row: {
    studioId: string;
    counts: Record<string, number>;
    importedByType: string;
    importedById: string;
    now: Date;
  },
): Promise<ClientImport> {
  const { now, ...values } = row;
  const rows = await tx
    .insert(clientImports)
    .values({ ...values, importedAt: now })
    .returning();
  return rows[0] as ClientImport;
}

export async function lockOpenImport(
  tx: StudioTx,
  importId: string,
): Promise<ClientImport | undefined> {
  const rows = await tx
    .select()
    .from(clientImports)
    .where(and(eq(clientImports.id, importId), isNull(clientImports.undoneAt)))
    .for('update');
  return rows[0];
}

/**
 * Removes the clients an import added, except those something else now refers
 * to: an enquiry, or a merge. Returns how many it removed and how many it kept.
 */
export async function removeImported(
  tx: StudioTx,
  importId: string,
  now: Date,
): Promise<{ removed: number; kept: number }> {
  const added = await tx
    .select({ id: clients.id })
    .from(clients)
    .where(and(eq(clients.importId, importId), listed));
  const ids = added.map((row) => row.id);
  if (ids.length === 0) return { removed: 0, kept: 0 };
  const referred = await tx
    .select({ id: leads.clientId })
    .from(leads)
    .where(inArray(leads.clientId, ids));
  const survivors = await tx
    .select({ id: clientMerges.survivorId })
    .from(clientMerges)
    .where(and(inArray(clientMerges.survivorId, ids), isNull(clientMerges.undoneAt)));
  const keep = new Set([...referred, ...survivors].map((row) => row.id));
  const remove = ids.filter((id) => !keep.has(id));
  if (remove.length > 0) {
    await tx
      .update(clients)
      .set({ deletedAt: now, updatedAt: now })
      .where(inArray(clients.id, remove));
  }
  return { removed: remove.length, kept: keep.size };
}

export async function markImportUndone(tx: StudioTx, importId: string, now: Date): Promise<void> {
  await tx.update(clientImports).set({ undoneAt: now }).where(eq(clientImports.id, importId));
}

/** The names of these clients, by id: for lists that name the client an enquiry became. */
export async function clientNames(
  tx: StudioTx,
  clientIds: readonly string[],
): Promise<Map<string, { firstName: string; lastName: string }>> {
  if (clientIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: clients.id, firstName: clients.firstName, lastName: clients.lastName })
    .from(clients)
    .where(inArray(clients.id, [...clientIds]));
  return new Map(rows.map(({ id, ...name }) => [id, name]));
}

/** The merges into this client that are still in force, newest first. */
export async function openMergesInto(tx: StudioTx, survivorId: string): Promise<ClientMerge[]> {
  return tx
    .select()
    .from(clientMerges)
    .where(and(eq(clientMerges.survivorId, survivorId), isNull(clientMerges.undoneAt)))
    .orderBy(desc(clientMerges.mergedAt));
}
