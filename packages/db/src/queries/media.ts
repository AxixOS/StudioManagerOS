import { and, desc, eq, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { assets, pages, pageVersions, type AssetPurpose } from '../schema/index.ts';

export type Asset = typeof assets.$inferSelect;

export interface NewAsset {
  /** Chosen by the caller, because the file's key in storage is made from it. */
  id: string;
  studioId: string;
  publicId: string;
  fileName: string;
  contentType: string;
  byteSize: number;
  originalKey: string;
  /** What the picture shows, if that is known when the upload begins. */
  alt?: string | null;
  /** A website photograph unless said otherwise (ADR 0054). Fixed from here on. */
  purpose?: AssetPurpose;
  createdByType: string;
  createdById: string;
}

/** Records a file whose upload is about to begin. */
export async function insertAsset(tx: StudioTx, asset: NewAsset): Promise<Asset> {
  const rows = await tx
    .insert(assets)
    .values({ ...asset, status: 'uploading' })
    .returning();
  return rows[0] as Asset;
}

/** One file, removed or not. */
export async function findAsset(tx: StudioTx, assetId: string): Promise<Asset | undefined> {
  const rows = await tx.select().from(assets).where(eq(assets.id, assetId));
  return rows[0];
}

/**
 * The files behind the public names a page uses. Removed files are not found,
 * and neither is a gallery's photograph: it has no public sizes (ADR 0054).
 */
export async function findAssetsByPublicId(
  tx: StudioTx,
  publicIds: readonly string[],
): Promise<Asset[]> {
  if (publicIds.length === 0) return [];
  return tx
    .select()
    .from(assets)
    .where(
      and(
        inArray(assets.publicId, [...publicIds]),
        isNull(assets.deletedAt),
        eq(assets.purpose, 'site'),
      ),
    );
}

/**
 * The library, newest first: every file that arrived, whatever became of it.
 * A file whose upload never finished is not listed, nor a gallery's photograph
 * (ADR 0054). `before` continues a list.
 */
export async function listAssets(
  tx: StudioTx,
  options: { limit: number; before?: string },
): Promise<Asset[]> {
  return tx
    .select()
    .from(assets)
    .where(
      and(
        isNull(assets.deletedAt),
        eq(assets.purpose, 'site'),
        ne(assets.status, 'uploading'),
        options.before === undefined ? undefined : lt(assets.id, options.before),
      ),
    )
    .orderBy(desc(assets.id))
    .limit(options.limit);
}

/** The website photographs a studio removed and can still put back, most recently removed first. */
export async function listRemovedAssets(tx: StudioTx, limit: number): Promise<Asset[]> {
  return tx
    .select()
    .from(assets)
    .where(
      and(isNotNull(assets.deletedAt), isNull(assets.erasingSince), eq(assets.purpose, 'site')),
    )
    .orderBy(desc(assets.deletedAt))
    .limit(limit);
}

/**
 * The browser says the file is in storage. Only an upload that is still open
 * can be confirmed, and only once: a second confirmation finds nothing.
 */
export async function markUploaded(
  tx: StudioTx,
  assetId: string,
  pendingUpload: unknown,
  now: Date,
): Promise<Asset | undefined> {
  const rows = await tx
    .update(assets)
    .set({ status: 'processing', pendingUpload, updatedAt: now })
    .where(and(eq(assets.id, assetId), eq(assets.status, 'uploading'), isNull(assets.deletedAt)))
    .returning();
  return rows[0];
}

export interface Processed {
  width: number;
  height: number;
  blur: string;
  variants: unknown[];
  pipelineVersion: number;
}

/** What the pipeline measured and made. A file that is ready may be made again by a newer pipeline. */
export async function recordProcessed(
  tx: StudioTx,
  assetId: string,
  result: Processed,
  now: Date,
): Promise<Asset | undefined> {
  const rows = await tx
    .update(assets)
    .set({ ...result, status: 'ready', failure: null, pendingUpload: null, updatedAt: now })
    .where(and(eq(assets.id, assetId), inArray(assets.status, ['processing', 'ready'])))
    .returning();
  return rows[0];
}

/** The pipeline refused the file. Only a file it was working on can fail. */
export async function recordFailure(
  tx: StudioTx,
  assetId: string,
  failure: string,
  now: Date,
): Promise<Asset | undefined> {
  const rows = await tx
    .update(assets)
    .set({ status: 'failed', failure, pendingUpload: null, updatedAt: now })
    .where(and(eq(assets.id, assetId), eq(assets.status, 'processing')))
    .returning();
  return rows[0];
}

export async function describeAsset(
  tx: StudioTx,
  assetId: string,
  alt: string | null,
  now: Date,
): Promise<Asset | undefined> {
  const rows = await tx
    .update(assets)
    // Whatever the studio says, a suggestion has done its work: it is gone with it.
    .set({ alt, altSuggestion: null, updatedAt: now })
    .where(and(eq(assets.id, assetId), isNull(assets.deletedAt)))
    .returning();
  return rows[0];
}

/**
 * Keeps a drafted description beside a photograph, only while the studio has
 * not described it. Answers the row, or nothing when there was none to suggest for.
 */
export async function suggestAlt(
  tx: StudioTx,
  assetId: string,
  suggestion: string,
  now: Date,
): Promise<Asset | undefined> {
  const rows = await tx
    .update(assets)
    .set({ altSuggestion: suggestion, updatedAt: now })
    .where(and(eq(assets.id, assetId), isNull(assets.deletedAt), isNull(assets.alt)))
    .returning();
  return rows[0];
}

/** Takes a file out of the library. The file itself stays in storage, so this can be undone. */
export async function removeAsset(
  tx: StudioTx,
  assetId: string,
  now: Date,
): Promise<Asset | undefined> {
  const rows = await tx
    .update(assets)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(assets.id, assetId), isNull(assets.deletedAt)))
    .returning();
  return rows[0];
}

export async function restoreAsset(
  tx: StudioTx,
  assetId: string,
  now: Date,
): Promise<Asset | undefined> {
  const rows = await tx
    .update(assets)
    .set({ deletedAt: null, updatedAt: now })
    // A file that is on its way out cannot come back: its bytes may be gone already.
    .where(and(eq(assets.id, assetId), isNotNull(assets.deletedAt), isNull(assets.erasingSince)))
    .returning();
  return rows[0];
}

/**
 * The point of no return for one removed file: from now on it cannot be put
 * back, and the job that erases its bytes may delete its row afterwards.
 */
export async function markErasing(
  tx: StudioTx,
  assetId: string,
  now: Date,
): Promise<Asset | undefined> {
  const rows = await tx
    .update(assets)
    .set({ erasingSince: now, updatedAt: now })
    .where(and(eq(assets.id, assetId), isNotNull(assets.deletedAt), isNull(assets.erasingSince)))
    .returning();
  return rows[0];
}

export interface Overdue {
  /** A removed file is kept until this long after its removal. */
  removedBefore: Date;
  /** An upload that began before this and never arrived will not arrive any more. */
  begunBefore: Date;
}

/**
 * Marks every file whose time is up, at most `limit` at once: removed long
 * enough ago, or an upload that never arrived. An upload nobody finished was
 * never in the library, so it counts as removed from this moment.
 */
export async function markOverdue(
  tx: StudioTx,
  { removedBefore, begunBefore }: Overdue,
  now: Date,
  limit: number,
): Promise<Asset[]> {
  const due = tx
    .select({ id: assets.id })
    .from(assets)
    .where(
      and(
        isNull(assets.erasingSince),
        or(
          and(isNotNull(assets.deletedAt), lte(assets.deletedAt, removedBefore)),
          and(
            eq(assets.status, 'uploading'),
            isNull(assets.deletedAt),
            lte(assets.createdAt, begunBefore),
          ),
        ),
      ),
    )
    .orderBy(assets.id)
    .limit(limit);
  return tx
    .update(assets)
    .set({
      deletedAt: sql`coalesce(${assets.deletedAt}, ${now.toISOString()}::timestamptz)`,
      erasingSince: now,
      updatedAt: now,
    })
    .where(inArray(assets.id, due))
    .returning();
}

/**
 * Files that were marked before `markedBefore` and are still there: the job
 * that erases them did not finish, and has to be told again.
 */
export async function listStillErasing(
  tx: StudioTx,
  markedBefore: Date,
  limit: number,
): Promise<Asset[]> {
  return tx
    .select()
    .from(assets)
    .where(and(isNotNull(assets.erasingSince), lte(assets.erasingSince, markedBefore)))
    .orderBy(assets.id)
    .limit(limit);
}

/**
 * Deletes the row of a file whose bytes are gone. Only a marked row can go:
 * the database refuses any other (`erased_only_when_marked`).
 */
export async function deleteErased(tx: StudioTx, assetId: string): Promise<boolean> {
  const rows = await tx
    .delete(assets)
    .where(and(eq(assets.id, assetId), isNotNull(assets.erasingSince)))
    .returning({ id: assets.id });
  return rows.length > 0;
}

/** A page that shows a file, and whether the version that shows it is the live one. */
export interface AssetUse {
  pageId: string;
  path: string;
  title: string;
  live: boolean;
}

/**
 * The pages that show a file: in the version the public sees, or in the newest
 * one. Older versions do not count; publishing one of them again checks its
 * pictures at that moment.
 *
 * A block names a file by its public name, 32 random characters, so looking
 * for that text in a version's blocks cannot find anything else.
 */
export async function pagesShowing(tx: StudioTx, publicId: string): Promise<AssetUse[]> {
  const rows = await tx
    .select({
      pageId: pages.id,
      path: pages.path,
      title: pageVersions.title,
      // A page that was never published has no live version to compare with: that is "no", not "unknown".
      live: sql<boolean>`coalesce(${pageVersions.id} = ${pages.publishedVersionId}, false)`,
    })
    .from(pages)
    .innerJoin(pageVersions, eq(pageVersions.pageId, pages.id))
    .where(
      and(
        sql`(${pageVersions.id} = ${pages.publishedVersionId} or ${pageVersions.version} = (
          select max(newer.version) from page_versions newer where newer.page_id = ${pages.id}
        ))`,
        sql`position(${publicId} in ${pageVersions.blocks}::text) > 0`,
      ),
    )
    .orderBy(pages.path);

  // A page whose live and newest versions both show it is one use, and a live one.
  const byPage = new Map<string, AssetUse>();
  for (const row of rows) {
    const known = byPage.get(row.pageId);
    if (known === undefined || (row.live && !known.live)) byPage.set(row.pageId, row);
  }
  return [...byPage.values()];
}
