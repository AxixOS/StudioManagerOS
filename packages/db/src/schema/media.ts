import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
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

export const ASSET_STATUSES = ['uploading', 'processing', 'ready', 'failed'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const ASSET_PURPOSES = ['site', 'gallery'] as const;
export type AssetPurpose = (typeof ASSET_PURPOSES)[number];

/**
 * One file a studio uploaded: today a photograph for its website (ADR 0011).
 *
 * The row is written when the upload begins, so the file's place in storage
 * comes from the row's own id and never from the file's name. The image
 * pipeline fills in what it measured and made; until then nothing can show it.
 *
 *   uploading   the browser is sending the file straight to storage
 *   processing  the file arrived, and the pipeline has it
 *   ready       sizes, placeholder and dimensions exist
 *   failed      the pipeline refused it, and `failure` says why
 */
export const assets = pgTable(
  'assets',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /**
     * The name the public knows the file by: it is in the address of every
     * derivative and in the blocks that show the picture. Random, so it says
     * nothing about the studio, and it is never the id.
     */
    publicId: text('public_id').notNull(),
    status: text('status').$type<AssetStatus>().notNull(),
    /**
     * site: a photograph for the website, made into public sizes. gallery: a client's
     * photograph, made into private sizes and proofs (ADR 0054). Fixed at upload.
     */
    purpose: text('purpose').$type<AssetPurpose>().notNull().default('site'),
    /** What the file was called on the studio's computer. Shown in the library, never part of a key. */
    fileName: text('file_name').notNull(),
    /** As announced at upload. The pipeline checks what the file really is. */
    contentType: text('content_type').notNull(),
    byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
    /** Where the untouched file lies in the private bucket. */
    originalKey: text('original_key').notNull(),
    /** A multipart upload still to be joined: its id and the parts the browser sent. */
    pendingUpload: jsonb('pending_upload'),
    /** In pixels, the way the picture is meant to be seen (its orientation applied). */
    width: integer('width'),
    height: integer('height'),
    /** A tiny blurred copy as a data URI, shown in the picture's place until it arrives. */
    blur: text('blur'),
    /** The sizes the pipeline made: format, width, height and bytes of each. */
    variants: jsonb('variants')
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Which edition of the pipeline made them. A newer edition can make them again. */
    pipelineVersion: integer('pipeline_version'),
    /** Why the pipeline refused the file, as a code. */
    failure: text('failure'),
    /** What the picture shows, for people who cannot see it. Required before it can go on a page. */
    alt: text('alt'),
    /**
     * A description a model drafted for a photograph onboarding brought over
     * without one (plan decision 8c). A suggestion only: it never stands in for
     * `alt`, and it is cleared when the studio describes the photograph.
     */
    altSuggestion: text('alt_suggestion'),
    /** user | assistant | mcp-studio | system */
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** Set when the studio removes the file. It can be put back until the file itself is erased. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    /**
     * The point of no return (ADR 0035): the file is to be erased for good, because
     * the studio said so or because the time a removed file is kept is over. From
     * here on it cannot be put back, and only now may the row itself go.
     */
    erasingSince: timestamp('erasing_since', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('assets_studio_id_id_key').on(table.studioId, table.id),
    unique('assets_public_id_key').on(table.publicId),
    unique('assets_original_key_key').on(table.originalKey),
    check('assets_public_id_is_a_token', sql`${table.publicId} ~ '^[a-f0-9]{32}$'`),
    check(
      'assets_status_is_known',
      sql`${table.status} in ('uploading', 'processing', 'ready', 'failed')`,
    ),
    check('assets_purpose_is_known', sql`${table.purpose} in ('site', 'gallery')`),
    check('assets_has_a_size', sql`${table.byteSize} > 0`),
    check('assets_variants_is_a_list', sql`jsonb_typeof(${table.variants}) = 'array'`),
    // Nothing is "ready" without the facts a page needs to show it without jumping.
    // `coalesce`, because a check passes when its answer is unknown, and a
    // missing width compared with anything is unknown.
    check(
      'assets_ready_is_measured',
      sql`${table.status} <> 'ready' or (coalesce(${table.width}, 0) > 0 and coalesce(${table.height}, 0) > 0 and coalesce(${table.pipelineVersion}, 0) > 0 and jsonb_array_length(${table.variants}) > 0)`,
    ),
    check(
      'assets_failed_says_why',
      sql`(${table.status} = 'failed') = (${table.failure} is not null)`,
    ),
    // Only a file the studio has removed can be on its way out.
    check(
      'assets_erasing_was_removed',
      sql`${table.erasingSince} is null or ${table.deletedAt} is not null`,
    ),
  ],
);
