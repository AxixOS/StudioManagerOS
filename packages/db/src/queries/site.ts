import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import { domains, pages, pageVersions, siteSettings } from '../schema/index.ts';

export type SiteSettings = typeof siteSettings.$inferSelect;
export type Page = typeof pages.$inferSelect;
export type PageVersion = typeof pageVersions.$inferSelect;
/** What a page is for. All three are lists of the same blocks. */
export type PageKind = 'page' | 'landing' | 'post';

export async function findSiteSettings(tx: StudioTx): Promise<SiteSettings | undefined> {
  const rows = await tx.select().from(siteSettings);
  return rows[0];
}

export async function saveSiteLook(
  tx: StudioTx,
  input: { studioId: string; layout: string; palette: string; now: Date },
): Promise<SiteSettings> {
  const { studioId, layout, palette, now } = input;
  const rows = await tx
    .insert(siteSettings)
    .values({ studioId, layout, palette, updatedAt: now })
    .onConflictDoUpdate({
      target: siteSettings.studioId,
      set: { layout, palette, updatedAt: now },
    })
    .returning();
  return rows[0] as SiteSettings;
}

/**
 * Switches the site's public MCP server on or off (ADR 0057). A studio that
 * never chose a look gets its settings row here, with the look it is given.
 */
export async function saveAnswersAssistants(
  tx: StudioTx,
  input: {
    studioId: string;
    answersAssistants: boolean;
    defaultLook: { layout: string; palette: string };
    now: Date;
  },
): Promise<SiteSettings> {
  const { studioId, answersAssistants, defaultLook, now } = input;
  const rows = await tx
    .insert(siteSettings)
    .values({ studioId, ...defaultLook, answersAssistants, updatedAt: now })
    .onConflictDoUpdate({
      target: siteSettings.studioId,
      set: { answersAssistants, updatedAt: now },
    })
    .returning();
  return rows[0] as SiteSettings;
}

/**
 * Saves what the site says about who runs it, and the studio's analytics ID.
 * A studio that never chose a look gets its settings row here, with the look
 * it is given.
 */
export async function saveSiteLegal(
  tx: StudioTx,
  input: {
    studioId: string;
    legal: unknown;
    analyticsId: string | null;
    defaultLook: { layout: string; palette: string };
    now: Date;
  },
): Promise<SiteSettings> {
  const { studioId, legal, analyticsId, defaultLook, now } = input;
  const rows = await tx
    .insert(siteSettings)
    .values({ studioId, ...defaultLook, legal, analyticsId, updatedAt: now })
    .onConflictDoUpdate({
      target: siteSettings.studioId,
      set: { legal, analyticsId, updatedAt: now },
    })
    .returning();
  return rows[0] as SiteSettings;
}

/** Writes what the foot of every page says, in every language at once (ADR 0062). */
export async function saveSiteFooter(
  tx: StudioTx,
  input: {
    studioId: string;
    footer: unknown;
    defaultLook: { layout: string; palette: string };
    now: Date;
  },
): Promise<SiteSettings> {
  const { studioId, footer, defaultLook, now } = input;
  const rows = await tx
    .insert(siteSettings)
    .values({ studioId, ...defaultLook, footer, updatedAt: now })
    .onConflictDoUpdate({ target: siteSettings.studioId, set: { footer, updatedAt: now } })
    .returning();
  return rows[0] as SiteSettings;
}

/** The host the studio's site is served on. Every other host of the studio redirects to it. */
export async function findPrimaryHost(tx: StudioTx): Promise<string | undefined> {
  const rows = await tx
    .select({ host: domains.host })
    .from(domains)
    .where(and(eq(domains.isPrimary, true), isNotNull(domains.verifiedAt)));
  return rows[0]?.host;
}

export interface NewPage {
  studioId: string;
  groupId: string;
  locale: string;
  path: string;
  navOrder: number | null;
  /** A page of the site, unless it says otherwise. */
  kind?: PageKind;
}

export async function insertPage(tx: StudioTx, page: NewPage): Promise<Page> {
  const rows = await tx.insert(pages).values(page).returning();
  return rows[0] as Page;
}

export async function findPage(tx: StudioTx, pageId: string): Promise<Page | undefined> {
  const rows = await tx.select().from(pages).where(eq(pages.id, pageId));
  return rows[0];
}

export async function findPageByPath(tx: StudioTx, path: string): Promise<Page | undefined> {
  const rows = await tx.select().from(pages).where(eq(pages.path, path));
  return rows[0];
}

export async function listPagesInGroup(tx: StudioTx, groupId: string): Promise<Page[]> {
  return tx.select().from(pages).where(eq(pages.groupId, groupId)).orderBy(asc(pages.locale));
}

export interface NewPageVersion {
  studioId: string;
  pageId: string;
  version: number;
  schemaVersion: number;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  blocks: unknown[];
  createdByType: string;
  createdById: string;
}

/**
 * When a page first went public, where that was before this system (a post
 * brought over from the old one, ADR 0062). Set once: a time already there stays.
 */
export async function setFirstPublished(tx: StudioTx, pageId: string, at: Date): Promise<boolean> {
  const rows = await tx
    .update(pages)
    .set({ firstPublishedAt: at })
    .where(and(eq(pages.id, pageId), isNull(pages.firstPublishedAt)))
    .returning({ id: pages.id });
  return rows.length > 0;
}

export async function insertPageVersion(
  tx: StudioTx,
  version: NewPageVersion,
): Promise<PageVersion> {
  const rows = await tx.insert(pageVersions).values(version).returning();
  return rows[0] as PageVersion;
}

export async function latestPageVersion(
  tx: StudioTx,
  pageId: string,
): Promise<PageVersion | undefined> {
  const rows = await tx
    .select()
    .from(pageVersions)
    .where(eq(pageVersions.pageId, pageId))
    .orderBy(desc(pageVersions.version))
    .limit(1);
  return rows[0];
}

/** A page's history, newest first: who cut which version and when, without the content. */
export async function listPageVersions(
  tx: StudioTx,
  pageId: string,
): Promise<
  Pick<PageVersion, 'id' | 'version' | 'title' | 'createdAt' | 'createdByType' | 'createdById'>[]
> {
  return tx
    .select({
      id: pageVersions.id,
      version: pageVersions.version,
      title: pageVersions.title,
      createdAt: pageVersions.createdAt,
      createdByType: pageVersions.createdByType,
      createdById: pageVersions.createdById,
    })
    .from(pageVersions)
    .where(eq(pageVersions.pageId, pageId))
    .orderBy(desc(pageVersions.version))
    .limit(200);
}

export async function findPageVersion(
  tx: StudioTx,
  pageId: string,
  version: number,
): Promise<PageVersion | undefined> {
  const rows = await tx
    .select()
    .from(pageVersions)
    .where(and(eq(pageVersions.pageId, pageId), eq(pageVersions.version, version)));
  return rows[0];
}

export async function findPageVersionById(
  tx: StudioTx,
  versionId: string,
): Promise<PageVersion | undefined> {
  const rows = await tx.select().from(pageVersions).where(eq(pageVersions.id, versionId));
  return rows[0];
}

/** Makes `versionId` the live version, or takes the page offline with `null`. */
export async function setPublishedVersion(
  tx: StudioTx,
  pageId: string,
  versionId: string | null,
  now: Date,
): Promise<Page | undefined> {
  const rows = await tx
    .update(pages)
    .set({
      publishedVersionId: versionId,
      publishedAt: versionId === null ? null : now,
      // The first time stays: publishing again or taking the page offline leaves it.
      ...(versionId === null
        ? {}
        : {
            firstPublishedAt: sql`coalesce(${pages.firstPublishedAt}, ${now.toISOString()}::timestamptz)`,
          }),
      updatedAt: now,
    })
    .where(eq(pages.id, pageId))
    .returning();
  return rows[0];
}

/**
 * Gives a page another address. For a page that was ever public the database
 * refuses this unless a redirect from the old address exists already, so the
 * caller writes that redirect first.
 */
export async function movePage(
  tx: StudioTx,
  pageId: string,
  path: string,
  now: Date,
): Promise<Page | undefined> {
  const rows = await tx
    .update(pages)
    .set({ path, updatedAt: now })
    .where(eq(pages.id, pageId))
    .returning();
  return rows[0];
}

/** Where a page stands in the menu, or `null` to take it out of the menu. */
export async function setNavOrder(
  tx: StudioTx,
  pageId: string,
  navOrder: number | null,
  now: Date,
): Promise<Page | undefined> {
  const rows = await tx
    .update(pages)
    .set({ navOrder, updatedAt: now })
    .where(eq(pages.id, pageId))
    .returning();
  return rows[0];
}

/** One line per page for the admin: where it lives, its newest version and what is live. */
export interface PageSummary {
  page: Page;
  latest: { version: number; title: string };
  publishedVersion: number | null;
}

export async function listPages(tx: StudioTx): Promise<PageSummary[]> {
  const rows = await tx.select().from(pages).orderBy(asc(pages.path));
  const newest = await tx
    .selectDistinctOn([pageVersions.pageId], {
      pageId: pageVersions.pageId,
      version: pageVersions.version,
      title: pageVersions.title,
    })
    .from(pageVersions)
    .orderBy(pageVersions.pageId, desc(pageVersions.version));
  const live = await tx
    .select({ pageId: pages.id, version: pageVersions.version })
    .from(pages)
    .innerJoin(pageVersions, eq(pageVersions.id, pages.publishedVersionId));

  const newestByPage = new Map(newest.map((row) => [row.pageId, row]));
  const liveByPage = new Map(live.map((row) => [row.pageId, row.version]));
  return rows.flatMap((page) => {
    const latest = newestByPage.get(page.id);
    // A page is created together with its first version, so this is never missing.
    if (latest === undefined) return [];
    return [
      {
        page,
        latest: { version: latest.version, title: latest.title },
        publishedVersion: liveByPage.get(page.id) ?? null,
      },
    ];
  });
}

/** A live page with the version the public may see. Drafts never come back from here. */
export interface PublishedPage {
  page: Page;
  version: PageVersion;
}

export async function findPublishedPage(
  tx: StudioTx,
  path: string,
): Promise<PublishedPage | undefined> {
  const rows = await tx
    .select({ page: pages, version: pageVersions })
    .from(pages)
    .innerJoin(pageVersions, eq(pageVersions.id, pages.publishedVersionId))
    .where(eq(pages.path, path));
  return rows[0];
}

/** Every live page, with the title of its live version. For the menu, the sitemap and hreflang. */
export interface PublishedPageLine {
  id: string;
  groupId: string;
  locale: string;
  path: string;
  navOrder: number | null;
  kind: string;
  title: string;
  /** What the version says about itself to search engines, or nothing. A list of posts shows it. */
  seoDescription: string | null;
  publishedAt: Date;
  /** When the page first went public. A page that never was has none. */
  firstPublishedAt: Date | null;
}

export async function listPublishedPages(tx: StudioTx): Promise<PublishedPageLine[]> {
  const rows = await tx
    .select({
      id: pages.id,
      groupId: pages.groupId,
      locale: pages.locale,
      path: pages.path,
      navOrder: pages.navOrder,
      kind: pages.kind,
      title: pageVersions.title,
      seoDescription: pageVersions.seoDescription,
      publishedAt: pages.publishedAt,
      firstPublishedAt: pages.firstPublishedAt,
    })
    .from(pages)
    .innerJoin(pageVersions, eq(pageVersions.id, pages.publishedVersionId))
    .orderBy(asc(pages.path));
  // `published_at` is set whenever `published_version_id` is (a table constraint).
  return rows.flatMap((row) =>
    row.publishedAt === null ? [] : [{ ...row, publishedAt: row.publishedAt }],
  );
}

/**
 * What every live page shows: the content of its live version. For the site
 * map, which names the photographs of each page. Not for a page view: that
 * reads one page.
 */
export async function listPublishedContent(
  tx: StudioTx,
): Promise<{ pageId: string; schemaVersion: number; blocks: unknown }[]> {
  return tx
    .select({
      pageId: pages.id,
      schemaVersion: pageVersions.schemaVersion,
      blocks: pageVersions.blocks,
    })
    .from(pages)
    .innerJoin(pageVersions, eq(pageVersions.id, pages.publishedVersionId));
}

/**
 * Sets the site's preview link, or clears it with `null`. Only the hash of the
 * link's secret is kept. A studio that never chose a look gets its settings
 * row here, with the look it is given.
 */
export async function savePreview(
  tx: StudioTx,
  input: {
    studioId: string;
    preview: { tokenHash: string; expiresAt: Date } | null;
    look: { layout: string; palette: string };
    now: Date;
  },
): Promise<SiteSettings> {
  const { studioId, preview, look, now } = input;
  const columns = {
    previewTokenHash: preview?.tokenHash ?? null,
    previewExpiresAt: preview?.expiresAt ?? null,
    updatedAt: now,
  };
  const rows = await tx
    .insert(siteSettings)
    .values({ studioId, ...look, ...columns })
    .onConflictDoUpdate({ target: siteSettings.studioId, set: columns })
    .returning();
  return rows[0] as SiteSettings;
}

/**
 * A page with its newest version, live or not. For a preview and for the
 * admin: the public reads `findPublishedPage`, which cannot return a draft.
 */
export async function findLatestPage(
  tx: StudioTx,
  path: string,
): Promise<PublishedPage | undefined> {
  const rows = await tx
    .select({ page: pages, version: pageVersions })
    .from(pages)
    .innerJoin(pageVersions, eq(pageVersions.pageId, pages.id))
    .where(eq(pages.path, path))
    .orderBy(desc(pageVersions.version))
    .limit(1);
  return rows[0];
}

/** Every page with the title of its newest version, as a preview's menu needs them. */
export async function listLatestPages(tx: StudioTx): Promise<PublishedPageLine[]> {
  return tx
    .selectDistinctOn([pages.id], {
      id: pages.id,
      groupId: pages.groupId,
      locale: pages.locale,
      path: pages.path,
      navOrder: pages.navOrder,
      kind: pages.kind,
      title: pageVersions.title,
      seoDescription: pageVersions.seoDescription,
      // A draft was never published: the moment its newest version was written stands in.
      publishedAt: pageVersions.createdAt,
      firstPublishedAt: pages.firstPublishedAt,
    })
    .from(pages)
    .innerJoin(pageVersions, eq(pageVersions.pageId, pages.id))
    .orderBy(pages.id, desc(pageVersions.version));
}
