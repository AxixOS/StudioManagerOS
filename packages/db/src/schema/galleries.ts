import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { clients } from './clients.ts';
import { assets } from './media.ts';
import { portalViewers } from './portal.ts';
import { studios } from './studios.ts';

export const GALLERY_DOWNLOADS = ['original', 'web', 'none'] as const;
export type GalleryDownloads = (typeof GALLERY_DOWNLOADS)[number];
export const GALLERY_ZIP_STATUSES = ['building', 'ready', 'failed'] as const;
export type GalleryZipStatus = (typeof GALLERY_ZIP_STATUSES)[number];

/**
 * Photographs a studio sends one client (ADR 0054). Seen only by the viewers
 * it was sent to, through the portal, until `open_until`.
 */
export const galleries = pgTable(
  'galleries',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    clientId: uuid('client_id').notNull(),
    /** Its name in the portal's addresses: random, never the id. */
    ref: text('ref').notNull(),
    title: text('title').notNull(),
    watermark: boolean('watermark').notNull().default(false),
    downloads: text('downloads').$type<GalleryDownloads>().notNull().default('original'),
    /** The client may send the studio a selection of favourites. */
    selecting: boolean('selecting').notNull().default(true),
    /** The most photographs a selection may hold; `null`: no limit. */
    selectionMax: integer('selection_max'),
    /** Closed from this moment on. Set at the first send unless the studio chose a date. */
    openUntil: timestamp('open_until', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    /** The approved send. A reminder before it closes goes out under it. */
    sendApprovalId: uuid('send_approval_id'),
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('galleries_studio_id_id_key').on(table.studioId, table.id),
    unique('galleries_ref_key').on(table.ref),
    check('galleries_ref_is_a_token', sql`${table.ref} ~ '^[a-f0-9]{32}$'`),
    check('galleries_title_is_not_empty', sql`length(btrim(${table.title})) > 0`),
    check('galleries_downloads_is_known', sql`${table.downloads} in ('original', 'web', 'none')`),
    // A clean copy of a proof never leaves: a watermarked gallery has no downloads.
    check('galleries_proofs_stay', sql`not ${table.watermark} or ${table.downloads} = 'none'`),
    check(
      'galleries_selection_max',
      sql`${table.selectionMax} is null or ${table.selectionMax} between 1 and 10000`,
    ),
    foreignKey({
      name: 'galleries_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    index('galleries_client_idx').on(table.studioId, table.clientId),
  ],
);

/**
 * A photograph of a gallery: an asset whose purpose is `gallery`. When the
 * asset is erased for good its row goes too.
 */
export const galleryPhotos = pgTable(
  'gallery_photos',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    galleryId: uuid('gallery_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('gallery_photos_studio_id_id_key').on(table.studioId, table.id),
    unique('gallery_photos_once').on(table.studioId, table.galleryId, table.assetId),
    foreignKey({
      name: 'gallery_photos_gallery_fk',
      columns: [table.studioId, table.galleryId],
      foreignColumns: [galleries.studioId, galleries.id],
    }),
    foreignKey({
      name: 'gallery_photos_asset_fk',
      columns: [table.studioId, table.assetId],
      foreignColumns: [assets.studioId, assets.id],
    }).onDelete('cascade'),
    index('gallery_photos_gallery_idx').on(table.studioId, table.galleryId, table.position),
  ],
);

/**
 * Who may look at a gallery (ADR 0054): its client, and the guests the studio
 * or the client added. Each is a portal viewer with picks of their own.
 */
export const galleryViewers = pgTable(
  'gallery_viewers',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    galleryId: uuid('gallery_id').notNull(),
    viewerId: uuid('viewer_id').notNull(),
    /** studio | client: who added them. The client of the gallery is added by the studio's send. */
    addedBy: text('added_by').notNull(),
    /** When the studio's send emailed them. A guest the client added is never emailed by us. */
    sentAt: timestamp('sent_at', { withTimezone: true }),
    /** When they sent the studio their selection, and how many it held. Their picks are fixed since. */
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    submittedCount: integer('submitted_count'),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('gallery_viewers_studio_id_id_key').on(table.studioId, table.id),
    unique('gallery_viewers_once').on(table.studioId, table.galleryId, table.viewerId),
    check('gallery_viewers_added_by', sql`${table.addedBy} in ('studio', 'client')`),
    check(
      'gallery_viewers_submitted',
      sql`(${table.submittedAt} is null) = (${table.submittedCount} is null)`,
    ),
    foreignKey({
      name: 'gallery_viewers_gallery_fk',
      columns: [table.studioId, table.galleryId],
      foreignColumns: [galleries.studioId, galleries.id],
    }),
    foreignKey({
      name: 'gallery_viewers_viewer_fk',
      columns: [table.studioId, table.viewerId],
      foreignColumns: [portalViewers.studioId, portalViewers.id],
    }),
    index('gallery_viewers_viewer_idx').on(table.studioId, table.viewerId),
  ],
);

/** One viewer's pick of one photograph (ADR 0054): a favourite and a rating. Never shared. */
export const galleryPicks = pgTable(
  'gallery_picks',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    galleryId: uuid('gallery_id').notNull(),
    viewerId: uuid('viewer_id').notNull(),
    photoId: uuid('photo_id').notNull(),
    favourite: boolean('favourite').notNull().default(false),
    /** One to five; `null`: not rated. */
    stars: smallint('stars'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('gallery_picks_studio_id_id_key').on(table.studioId, table.id),
    unique('gallery_picks_once').on(table.studioId, table.viewerId, table.photoId),
    check('gallery_picks_stars', sql`${table.stars} is null or ${table.stars} between 1 and 5`),
    foreignKey({
      name: 'gallery_picks_viewer_fk',
      columns: [table.studioId, table.galleryId, table.viewerId],
      foreignColumns: [galleryViewers.studioId, galleryViewers.galleryId, galleryViewers.viewerId],
    }),
    foreignKey({
      name: 'gallery_picks_photo_fk',
      columns: [table.studioId, table.photoId],
      foreignColumns: [galleryPhotos.studioId, galleryPhotos.id],
    }).onDelete('cascade'),
  ],
);

/**
 * A ZIP of a gallery's downloads, built by a job (ADR 0054). Used again while
 * what it holds (`contents`) is still what the gallery offers; erased after a week.
 */
export const galleryZips = pgTable(
  'gallery_zips',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    galleryId: uuid('gallery_id').notNull(),
    /** A hash of the photographs, their order, the kind of download and the pipeline's edition. */
    contents: text('contents').notNull(),
    downloads: text('downloads').$type<GalleryDownloads>().notNull(),
    photoCount: integer('photo_count').notNull(),
    status: text('status').$type<GalleryZipStatus>().notNull().default('building'),
    objectKey: text('object_key').notNull(),
    byteSize: bigint('byte_size', { mode: 'number' }),
    failure: text('failure'),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    erasedAt: timestamp('erased_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('gallery_zips_studio_id_id_key').on(table.studioId, table.id),
    unique('gallery_zips_object_key').on(table.objectKey),
    check('gallery_zips_status_is_known', sql`${table.status} in ('building', 'ready', 'failed')`),
    check('gallery_zips_downloads', sql`${table.downloads} in ('original', 'web')`),
    check(
      'gallery_zips_failed_says_why',
      sql`(${table.status} = 'failed') = (${table.failure} is not null)`,
    ),
    foreignKey({
      name: 'gallery_zips_gallery_fk',
      columns: [table.studioId, table.galleryId],
      foreignColumns: [galleries.studioId, galleries.id],
    }),
    index('gallery_zips_gallery_idx').on(table.studioId, table.galleryId, table.contents),
  ],
);
