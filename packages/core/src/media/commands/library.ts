/**
 * The studio's library of uploaded photographs: looking at it, describing a
 * picture, and taking one out or putting it back.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { altSchema } from '../../site/domain/media.ts';
import { assetDto, assetUseDto, toAssetDto } from './dto.ts';

const PAGE_SIZE = 60;

export const assetList = defineCommand({
  name: 'asset.list',
  summary: 'List the photographs in the library, newest first.',
  input: z.strictObject({
    /** Continues a list after the last photograph already seen. */
    before: z.uuid().optional(),
  }),
  output: z.strictObject({
    assets: z.array(assetDto),
    /** Pass as `before` for the next photographs, or `null` when these were the last. */
    next: z.uuid().nullable(),
    /** Photographs the studio took out and can still put back. */
    removed: z.array(assetDto),
  }),
  permission: 'media:read',
  effect: 'read',
  async handler(ctx, input) {
    // One more than a page, to know whether there is a next one.
    const rows = await queries.media.listAssets(ctx.tx, {
      limit: PAGE_SIZE + 1,
      ...(input.before === undefined ? {} : { before: input.before }),
    });
    const page = rows.slice(0, PAGE_SIZE);
    const removed = await queries.media.listRemovedAssets(ctx.tx, 20);
    return {
      assets: page.map(toAssetDto),
      next: rows.length > PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
      removed: removed.map(toAssetDto),
    };
  },
});

export const assetGet = defineCommand({
  name: 'asset.get',
  summary: 'Read one photograph, and which pages show it.',
  input: z.strictObject({ assetId: z.uuid() }),
  output: z.strictObject({ asset: assetDto, uses: z.array(assetUseDto) }),
  permission: 'media:read',
  effect: 'read',
  async handler(ctx, input) {
    const asset = await queries.media.findAsset(ctx.tx, input.assetId);
    if (asset === undefined) throw new CommandError('not_found', 'asset');
    const uses = await queries.media.pagesShowing(ctx.tx, asset.publicId);
    return {
      asset: toAssetDto(asset),
      uses: uses.map(({ path, title, live }) => ({ path, title, live })),
    };
  },
});

export const assetDescribe = defineCommand({
  name: 'asset.describe',
  summary: 'Say in words what a photograph shows, for people who cannot see it.',
  input: z.strictObject({ assetId: z.uuid(), alt: altSchema.nullable() }),
  output: assetDto,
  permission: 'media:edit',
  effect: 'write',
  async handler(ctx, input) {
    const asset = await queries.media.describeAsset(ctx.tx, input.assetId, input.alt, ctx.now);
    if (asset === undefined) throw new CommandError('not_found', 'asset');
    ctx.entity('asset', asset.id);
    return toAssetDto(asset);
  },
});

/**
 * Takes a photograph out of the library. The file stays in storage, so this can
 * be undone, which is why it runs without an approval step: erasing the file
 * itself is a different action, and that one will need a person.
 *
 * A photograph that a page shows cannot be taken out. Otherwise a page the
 * public sees would lose a picture without anybody having decided that.
 */
export const assetRemove = defineCommand({
  name: 'asset.remove',
  summary: 'Take a photograph out of the library. It can be put back.',
  input: z.strictObject({ assetId: z.uuid() }),
  output: assetDto,
  permission: 'media:edit',
  effect: 'write',
  async handler(ctx, input) {
    const asset = await queries.media.findAsset(ctx.tx, input.assetId);
    if (asset === undefined || asset.deletedAt !== null) {
      throw new CommandError('not_found', 'asset');
    }
    const uses = await queries.media.pagesShowing(ctx.tx, asset.publicId);
    if (uses.length > 0) throw new CommandError('conflict', 'in_use');
    const removed = await queries.media.removeAsset(ctx.tx, asset.id, ctx.now);
    if (removed === undefined) throw new CommandError('not_found', 'asset');
    ctx.entity('asset', removed.id);
    return toAssetDto(removed);
  },
});

export const assetRestore = defineCommand({
  name: 'asset.restore',
  summary: 'Put a photograph back into the library.',
  input: z.strictObject({ assetId: z.uuid() }),
  output: assetDto,
  permission: 'media:edit',
  effect: 'write',
  async handler(ctx, input) {
    const restored = await queries.media.restoreAsset(ctx.tx, input.assetId, ctx.now);
    if (restored === undefined) throw new CommandError('not_found', 'asset');
    ctx.entity('asset', restored.id);
    return toAssetDto(restored);
  },
});
