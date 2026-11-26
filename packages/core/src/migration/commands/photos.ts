/**
 * The old photographs' bytes (ADR 0062): an import makes a gallery photograph
 * whose bytes are awaited, and the jobs app copies them from the old object
 * store into the studio's own, then says so here, so the image pipeline makes
 * its sizes as for any upload.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';

export const migrationPhotos = defineCommand({
  name: 'migration.photos',
  summary: 'List the imported photographs whose bytes are still to be copied from the old store.',
  input: z.strictObject({ after: z.string().nullable(), limit: z.int().min(1).max(100) }),
  output: z.strictObject({
    photos: z.array(
      z.strictObject({
        assetId: z.uuid(),
        /** The old row's id: the job reads where its file lies from the old database. */
        sourceId: z.string(),
        key: z.string(),
        byteSize: z.int(),
        contentType: z.string(),
      }),
    ),
  }),
  permission: 'migration:import',
  effect: 'read',
  category: 'data-export',
  async handler(ctx, { after, limit }) {
    const records = await queries.migration.importedOf(ctx.tx, 'gallery_images', after, limit);
    const photos = [];
    for (const record of records) {
      const asset = await queries.media.findAsset(ctx.tx, record.targetId);
      if (asset?.status !== 'uploading' || asset.deletedAt !== null) continue;
      photos.push({
        assetId: asset.id,
        sourceId: record.sourceId,
        key: asset.originalKey,
        byteSize: asset.byteSize,
        contentType: asset.contentType,
      });
    }
    return { photos };
  },
});

export const migrationPhotoCopied = defineCommand({
  name: 'migration.photo-copied',
  summary: "Say that an old photograph's bytes are in the studio's store, so its sizes are made.",
  input: z.strictObject({ assetId: z.uuid() }),
  output: z.strictObject({ ok: z.literal(true) }),
  permission: 'migration:import',
  effect: 'write',
  category: 'data-export',
  async handler(ctx, { assetId }) {
    const asset = await queries.media.findAsset(ctx.tx, assetId);
    if (asset === undefined || asset.deletedAt !== null)
      throw new CommandError('not_found', 'asset');
    if (asset.status !== 'uploading') return { ok: true as const };
    // The job wrote it in one piece and read it back: no parts to confirm.
    const uploaded = await queries.media.markUploaded(ctx.tx, asset.id, null, ctx.now);
    if (uploaded !== undefined)
      await ctx.emit('asset/uploaded', { studioId: ctx.studioId, assetId });
    ctx.entity('asset', asset.id);
    return { ok: true as const };
  },
});
