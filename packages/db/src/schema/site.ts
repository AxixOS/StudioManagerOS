import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { studios } from './studios.ts';

/**
 * How a studio's public site looks: a layout and a palette (ADR 0013). One row
 * per studio, absent until the studio first chooses; the site then uses the
 * default look. The allowed keys live in the command layer, so a new look
 * needs no migration.
 */
export const siteSettings = pgTable(
  'site_settings',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    layout: text('layout').notNull(),
    palette: text('palette').notNull(),
    /**
     * Lets somebody without an account see the site's drafts for a while: the
     * SHA-256 of a link's secret part. The secret itself is shown once and
     * never stored.
     */
    previewTokenHash: text('preview_token_hash'),
    previewExpiresAt: timestamp('preview_expires_at', { withTimezone: true }),
    /**
     * What the site says about who runs it (plan decision 9): the facts of its
     * imprint and privacy policy. Its shape is the command layer's
     * `legalProfileSchema`. `null` until the studio has given them.
     */
    legal: jsonb('legal'),
    /** The studio's own Google Analytics measurement ID. Loaded on its site only after consent. */
    analyticsId: text('analytics_id'),
    /**
     * Whether the site's public MCP server answers customers' AI assistants
     * (plan decision 19, ADR 0057): on until the studio switches it off.
     */
    answersAssistants: boolean('answers_assistants').notNull().default(true),
    /**
     * What the foot of every page says besides the legal links (ADR 0062): the
     * studio's address, opening hours and links, as formatted text per language,
     * e.g. `{ "de": { "type": "doc", … } }`. Its shape is the command layer's `footerSchema`.
     */
    footer: jsonb('footer'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('site_settings_studio_id_id_key').on(table.studioId, table.id),
    unique('site_settings_one_per_studio').on(table.studioId),
    check('site_settings_layout_is_a_key', sql`${table.layout} ~ '^[a-z][a-z0-9-]{0,39}$'`),
    check('site_settings_palette_is_a_key', sql`${table.palette} ~ '^[a-z][a-z0-9-]{0,39}$'`),
    // A preview link has an end. One that never expires would be a second, unlisted public site.
    check(
      'site_settings_preview_has_an_end',
      sql`(${table.previewTokenHash} is null) = (${table.previewExpiresAt} is null)`,
    ),
    check(
      'site_settings_footer_is_an_object',
      sql`${table.footer} is null or jsonb_typeof(${table.footer}) = 'object'`,
    ),
    check(
      'site_settings_legal_is_an_object',
      sql`${table.legal} is null or jsonb_typeof(${table.legal}) = 'object'`,
    ),
    check(
      'site_settings_analytics_id_is_one',
      sql`${table.analyticsId} is null or ${table.analyticsId} ~ '^G-[A-Z0-9]{4,16}$'`,
    ),
    check(
      'site_settings_preview_is_a_hash',
      sql`${table.previewTokenHash} is null or ${table.previewTokenHash} ~ '^[a-f0-9]{64}$'`,
    ),
  ],
);

// Pages and versions point at each other (a page at its live version, a version
// at its page). Each table's constraint list therefore names its return type, so
// TypeScript can work out one table's type without first knowing the other's.

/**
 * One page of a studio's public site, in one language. The same page in another
 * language is another row with the same `group_id`, which is how the site knows
 * the real pairs for hreflang.
 *
 * A page is live exactly when `published_version_id` is set. The public site
 * reads that version and nothing else.
 */
export const pages = pgTable(
  'pages',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    groupId: uuid('group_id').notNull(),
    locale: text('locale').notNull(),
    /**
     * What the page is for: a page of the site, a landing page, or a blog post.
     * All three are lists of the same blocks, drawn by the same renderer; the
     * kind decides where the page shows up (the menu, the list of posts).
     */
    kind: text('kind').notNull().default('page'),
    /**
     * The address on the studio's host, e.g. `/` or `/en/prices`. It can change,
     * but an address that was ever public never just disappears: the database
     * refuses the change unless a redirect from the old address exists.
     */
    path: text('path').notNull(),
    /** Position in the site's menu. NULL keeps the page out of the menu. */
    navOrder: integer('nav_order'),
    publishedVersionId: uuid('published_version_id'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    /** When the page first went public. Set once, and kept when it is published again or taken offline. */
    firstPublishedAt: timestamp('first_published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('pages_studio_id_id_key').on(table.studioId, table.id),
    unique('pages_one_path_per_studio').on(table.studioId, table.path),
    unique('pages_one_locale_per_group').on(table.studioId, table.groupId, table.locale),
    check('pages_locale_is_a_language', sql`${table.locale} ~ '^[a-z]{2}$'`),
    check('pages_kind_is_known', sql`${table.kind} in ('page', 'landing', 'post')`),
    // A page that is public has been public for the first time at some moment.
    check(
      'pages_published_has_a_first_time',
      sql`${table.publishedAt} is null or ${table.firstPublishedAt} is not null`,
    ),
    // Lower-case words joined by hyphens, no trailing slash: one spelling per address.
    check('pages_path_is_canonical', sql`${table.path} ~ '^(/|(/[a-z0-9]+(-+[a-z0-9]+)*)+)$'`),
    check(
      'pages_published_together',
      sql`(${table.publishedVersionId} is null) = (${table.publishedAt} is null)`,
    ),
    // The live version must be a version of this very page, in this studio.
    foreignKey({
      name: 'pages_published_version_fk',
      columns: [table.studioId, table.id, table.publishedVersionId],
      foreignColumns: [pageVersions.studioId, pageVersions.pageId, pageVersions.id],
    }),
  ],
);

/**
 * What a page said at one moment: its title, its search texts and its blocks.
 * A version is never changed or deleted (the application role may only insert
 * and read), so publishing an older number is the undo, and a draft is simply
 * a version newer than the live one.
 */
export const pageVersions = pgTable(
  'page_versions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    pageId: uuid('page_id').notNull(),
    /** 1, 2, 3 … per page. A save names the number it was based on; a stale one is refused. */
    version: integer('version').notNull(),
    /** Which edition of the block vocabulary the content was written in. */
    schemaVersion: integer('schema_version').notNull(),
    title: text('title').notNull(),
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    /** A list of typed blocks. Validated by the command layer, rendered by one renderer. */
    blocks: jsonb('blocks').notNull(),
    /** user | assistant | mcp-studio | system */
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('page_versions_studio_id_id_key').on(table.studioId, table.id),
    unique('page_versions_page_id_id_key').on(table.studioId, table.pageId, table.id),
    unique('page_versions_one_number_per_page').on(table.studioId, table.pageId, table.version),
    check('page_versions_number_is_positive', sql`${table.version} > 0`),
    check('page_versions_blocks_is_a_list', sql`jsonb_typeof(${table.blocks}) = 'array'`),
    foreignKey({
      name: 'page_versions_page_fk',
      columns: [table.studioId, table.pageId],
      foreignColumns: [pages.studioId, pages.id],
    }),
  ],
);

/**
 * An address that leads somewhere else on the same site: a page that moved, or
 * an address of the studio's old website (ADR 0038). A visitor who asks for
 * `from_path` is answered with a permanent redirect to `to_path`.
 *
 * `from_path` is kept in one spelling (lower case, no trailing slash), which is
 * the spelling a request is brought into before it is looked up. An old address
 * may hold what a page's address may not: a dot, an underscore, an umlaut.
 */
export const redirects = pgTable(
  'redirects',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    fromPath: text('from_path').notNull(),
    toPath: text('to_path').notNull(),
    /** moved (a page changed its address) | added (a person typed it) | imported (a list of old addresses) */
    reason: text('reason').notNull(),
    /** user | assistant | mcp-studio | system */
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('redirects_studio_id_id_key').on(table.studioId, table.id),
    unique('redirects_one_per_address').on(table.studioId, table.fromPath),
    check(
      'redirects_from_is_one_spelling',
      sql`${table.fromPath} ~ '^/[^[:space:][:cntrl:]?#]*$' and ${table.fromPath} !~ '[A-Z]' and (${table.fromPath} = '/' or ${table.fromPath} !~ '/$') and length(${table.fromPath}) <= 400`,
    ),
    // The same shape as a page's address: a redirect leads to a page of this site.
    check('redirects_to_is_canonical', sql`${table.toPath} ~ '^(/|(/[a-z0-9]+(-+[a-z0-9]+)*)+)$'`),
    check('redirects_lead_elsewhere', sql`${table.fromPath} <> ${table.toPath}`),
    check('redirects_reason_is_known', sql`${table.reason} in ('moved', 'added', 'imported')`),
  ],
);

/**
 * What somebody is typing into a page right now: its working copy (ADR 0037).
 * At most one per page, and absent while nothing was changed since the newest
 * version. The editor saves into it every few seconds; a version is cut from it
 * only when a person publishes or keeps one, and the row is gone again.
 *
 * It may be unfinished (a heading still empty), so it is never shown to the
 * public and never drawn before it has passed the block vocabulary.
 */
export const pageDrafts = pgTable(
  'page_drafts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    pageId: uuid('page_id').notNull(),
    /** 1, 2, 3 … per working copy. A save names the number it saw; a stale one is refused. */
    revision: integer('revision').notNull(),
    /** Title, search texts and blocks as they were typed. Its shape is checked when a version is cut. */
    document: jsonb('document').notNull(),
    /** user | assistant | mcp-studio | system */
    updatedByType: text('updated_by_type').notNull(),
    updatedById: text('updated_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('page_drafts_studio_id_id_key').on(table.studioId, table.id),
    unique('page_drafts_one_per_page').on(table.studioId, table.pageId),
    check('page_drafts_revision_is_positive', sql`${table.revision} > 0`),
    check('page_drafts_document_is_an_object', sql`jsonb_typeof(${table.document}) = 'object'`),
    foreignKey({
      name: 'page_drafts_page_fk',
      columns: [table.studioId, table.pageId],
      foreignColumns: [pages.studioId, pages.id],
    }),
  ],
);

/**
 * A publication a person approved for a later moment (ADR 0042). At most one
 * per page. The jobs app publishes it when its moment comes and then removes
 * it; cancelling it removes it too. Nothing about it is ever changed in place:
 * a new moment is a new schedule.
 */
export const pageSchedules = pgTable(
  'page_schedules',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    pageId: uuid('page_id').notNull(),
    /** The version that goes live: the one the person saw when they approved. */
    versionId: uuid('version_id').notNull(),
    publishAt: timestamp('publish_at', { withTimezone: true }).notNull(),
    /** user | assistant | mcp-studio | system */
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('page_schedules_studio_id_id_key').on(table.studioId, table.id),
    unique('page_schedules_one_per_page').on(table.studioId, table.pageId),
    foreignKey({
      name: 'page_schedules_page_fk',
      columns: [table.studioId, table.pageId],
      foreignColumns: [pages.studioId, pages.id],
    }),
    // The version is one of this page's own.
    foreignKey({
      name: 'page_schedules_version_fk',
      columns: [table.studioId, table.pageId, table.versionId],
      foreignColumns: [pageVersions.studioId, pageVersions.pageId, pageVersions.id],
    }),
  ],
);
