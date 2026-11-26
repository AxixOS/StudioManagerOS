/**
 * What every writer of an imported row is given, and the few steps they share
 * (ADR 0062). A writer runs inside the batch command's transaction, as the
 * jobs app, under the approved import. It writes rows and nothing else: no
 * event, no email, no audit entry of its own, and no migration record (the
 * batch command keeps those).
 */
import { queries } from '@studio/db';
import { actorId, type CommandContext } from '../../kernel/index.ts';

export interface WriteContext {
  /** Inside the batch command's `withStudio` transaction; `ctx.actor` is the jobs actor. */
  ctx: CommandContext;
  runId: string;
  /** The approved `migration.import` proposal: what imported documents and payments name as their author. */
  approvalId: string;
  currency: string;
  locale: 'de' | 'en';
  timeZone: string;
  /** The VAT rate a session voucher of the studio is sold at, in basis points. */
  rateBp: number;
}

/** The new row an old one became, or the code why it did not become one. */
export type Written = { targetId: string } | { skipped: string };

export const skipped = (code: string): Written => ({ skipped: code });

/** Who wrote an imported row: the import, named by its approval. */
export const importedBy = (w: WriteContext): string => `migration:${w.approvalId}`;

/** How the actor writes itself on a row. */
export const author = (w: WriteContext): { createdByType: string; createdById: string } => ({
  createdByType: w.ctx.actor.kind,
  createdById: actorId(w.ctx.actor),
});

/** The new id of one old row an earlier kind brought over, by its old table. */
export async function targetOf(
  w: WriteContext,
  oldTable: string,
  oldId: string,
): Promise<string | undefined> {
  return (await queries.migration.targetsOf(w.ctx.tx, oldTable, [oldId])).get(oldId);
}

/** A lead source of this name, found or made. Without a name: none. */
export async function leadSourceNamed(
  w: WriteContext,
  name: string | null,
): Promise<string | null> {
  if (name === null) return null;
  const find = async (): Promise<string | undefined> =>
    (await queries.offer.allLeadSources(w.ctx.tx)).find(
      (source) => source.name.trim().toLowerCase() === name.trim().toLowerCase(),
    )?.id;
  const found = await find();
  if (found !== undefined) return found;
  const made = await queries.offer.insertLeadSource(w.ctx.tx, {
    studioId: w.ctx.studioId,
    name: name.trim().slice(0, 80),
    now: w.ctx.now,
  });
  return made?.id ?? (await find()) ?? null;
}
