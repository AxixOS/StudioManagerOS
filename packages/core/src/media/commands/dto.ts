/**
 * What leaves the command layer about an uploaded file. For the admin only:
 * the public is never told about a file, only about the pictures on a page
 * (`pictureSchema`, in the site's own answers).
 */
import { ASSET_STATUSES, type queries } from '@studio/db';
import { z } from 'zod';
import { pictureRefSchema, pictureSchema } from '../../site/domain/media.ts';
import { erasedAfter, pictureOf } from '../domain/assets.ts';

export const assetDto = z.strictObject({
  id: z.uuid(),
  /** The name a block uses for this picture. */
  ref: pictureRefSchema,
  status: z.enum(ASSET_STATUSES),
  fileName: z.string(),
  contentType: z.string(),
  byteSize: z.int(),
  /** What the picture shows, in words. `null` until the studio has said. */
  alt: z.string().nullable(),
  /** A description a model drafted, for the studio to use, change or replace. Never shown on a page. */
  suggestion: z.string().nullable(),
  /** Why the pipeline refused the file, as a code. */
  failure: z.string().nullable(),
  /** Everything needed to show it. `null` until the pipeline is done. */
  picture: pictureSchema.nullable(),
  createdAt: z.iso.datetime(),
  /** When the studio took it out of the library, if it did. */
  removedAt: z.iso.datetime().nullable(),
  /** Until when it can be put back. After that its files are erased for good. */
  erasedAfter: z.iso.datetime().nullable(),
});
export type AssetDto = z.infer<typeof assetDto>;

export function toAssetDto(asset: queries.media.Asset): AssetDto {
  return {
    id: asset.id,
    ref: asset.publicId,
    status: asset.status,
    fileName: asset.fileName,
    contentType: asset.contentType,
    byteSize: asset.byteSize,
    alt: asset.alt,
    suggestion: asset.altSuggestion,
    failure: asset.failure,
    picture: asset.status === 'ready' ? (pictureOf(asset) ?? null) : null,
    createdAt: asset.createdAt.toISOString(),
    removedAt: asset.deletedAt?.toISOString() ?? null,
    erasedAfter: asset.deletedAt === null ? null : erasedAfter(asset.deletedAt).toISOString(),
  };
}

/** A page that shows a file. */
export const assetUseDto = z.strictObject({
  path: z.string(),
  title: z.string(),
  /** Whether it is the version the public sees that shows it. */
  live: z.boolean(),
});
export type AssetUseDto = z.infer<typeof assetUseDto>;
