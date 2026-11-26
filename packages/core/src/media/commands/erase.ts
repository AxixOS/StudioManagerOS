/**
 * Erasing a photograph for good (ADR 0035).
 *
 * Removing a photograph can be undone for a week (`KEEP_REMOVED_DAYS`). Two
 * things end that week early or on time, and both pass one point of no return,
 * `erasing_since`, after which the photograph cannot be put back:
 *
 *   - a person erases it now. That cannot be undone, so it is a proposal the
 *     person approves, like publishing.
 *   - the week is over. A job asks once a day, and this layer decides what is
 *     due: the job holds no rule and cannot name a photograph.
 *
 * The bytes are the job's work (ADR 0007). It asks what to erase, erases it,
 * and only then lets the row go, so a failure in between leaves a row that
 * says what is still to be done.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { gallerySizeKey, gallerySizesFor } from '../../galleries/domain/galleries.ts';
import {
  erasedAfter,
  multipartSchema,
  overdueAt,
  variantPath,
  variantSchema,
} from '../domain/assets.ts';

const input = z.strictObject({ assetId: z.uuid() });

/** How many photographs one run of the daily job marks. It asks again while there are more. */
const BATCH = 100;

/** A photograph that was removed and can still be put back. */
async function removed(
  tx: StudioTx,
  assetId: string,
): Promise<queries.media.Asset & { deletedAt: Date }> {
  const asset = await queries.media.findAsset(tx, assetId);
  if (asset === undefined || asset.erasingSince !== null) {
    throw new CommandError('not_found', 'asset');
  }
  // It is back in the library, or never left it: there is nothing to erase.
  if (asset.deletedAt === null) throw new CommandError('conflict', 'not_removed');
  return { ...asset, deletedAt: asset.deletedAt };
}

export const assetErase = defineCommand({
  name: 'asset.erase',
  summary: 'Erase a removed photograph for good, now. It cannot be put back afterwards.',
  input,
  output: input,
  permission: 'media:edit',
  effect: 'delete',
  async preview(ctx, { assetId }) {
    const asset = await removed(ctx.tx, assetId);
    return {
      facts: [
        { key: 'file', value: asset.fileName },
        { key: 'removed', value: asset.deletedAt.toISOString() },
        // What happens if the person does nothing.
        { key: 'otherwise', value: erasedAfter(asset.deletedAt).toISOString() },
      ],
    };
  },
  async handler(ctx, { assetId }) {
    // Checked again: it may have been put back between the preview and the approval.
    const asset = await removed(ctx.tx, assetId);
    const marked = await queries.media.markErasing(ctx.tx, asset.id, ctx.now);
    if (marked === undefined) throw new CommandError('not_found', 'asset');
    await ctx.emit('asset/erase-due', { studioId: ctx.studioId, assetId: asset.id });
    ctx.entity('asset', asset.id);
    return { assetId: asset.id };
  },
});

/**
 * The daily job's one question. It is a `write` and not a `delete`, although
 * photographs are erased because of it: the decision is the rule a person was
 * shown when they removed the photograph, and a proposal nobody is there to
 * approve would keep every removed photograph for ever. The job cannot choose
 * what is due and cannot erase anything a person has not removed.
 */
export const assetExpire = defineCommand({
  name: 'asset.expire',
  summary:
    'Start erasing the photographs whose time is up: removed a week ago, or an upload that never arrived.',
  input: z.strictObject({}),
  output: z.strictObject({
    marked: z.int(),
    /** Photographs whose erasing began long ago and did not finish: the job is told again. */
    again: z.int(),
    /** There were more than one run takes. Ask again. */
    more: z.boolean(),
  }),
  permission: 'assets:process',
  effect: 'write',
  async handler(ctx) {
    const overdue = overdueAt(ctx.now);
    const due = await queries.media.markOverdue(ctx.tx, overdue, ctx.now, BATCH);
    const stuck = await queries.media.listStillErasing(ctx.tx, overdue.markedBefore, BATCH);
    for (const asset of [...due, ...stuck]) {
      await ctx.emit('asset/erase-due', { studioId: ctx.studioId, assetId: asset.id });
    }
    return { marked: due.length, again: stuck.length, more: due.length === BATCH };
  },
});

/** Everything the job needs to erase one photograph's files, loaded inside the studio's context. */
export const assetErasingJob = defineCommand({
  name: 'asset.erasing-job',
  summary: 'Load which files of a photograph the job has to erase.',
  input,
  output: z.strictObject({
    assetId: z.uuid(),
    /** `null` when there is nothing to do: the photograph is already forgotten, or is not on its way out. */
    files: z
      .strictObject({
        /** In the private bucket. */
        originalKey: z.string(),
        /** In the public bucket: every size the pipeline made of a website photograph. */
        derivatives: z.array(z.string()),
        /** In the private bucket: every size and proof made of a gallery photograph (ADR 0054). */
        privateSizes: z.array(z.string()),
        /** A multipart upload storage never joined, to be abandoned. */
        multipartUploadId: z.string().nullable(),
      })
      .nullable(),
  }),
  permission: 'assets:process',
  effect: 'read',
  async handler(ctx, { assetId }) {
    const asset = await queries.media.findAsset(ctx.tx, assetId);
    if (asset === undefined || asset.erasingSince === null) return { assetId, files: null };
    const variants = z.array(variantSchema).catch([]).parse(asset.variants);
    const version = asset.pipelineVersion;
    const gallery = asset.purpose === 'gallery';
    return {
      assetId,
      files: {
        originalKey: asset.originalKey,
        privateSizes:
          !gallery || version === null || asset.width === null
            ? []
            : gallerySizesFor(asset.width).map((size) =>
                gallerySizeKey(asset.publicId, version, size),
              ),
        derivatives:
          gallery || version === null
            ? []
            : variants.map((variant) =>
                variantPath(asset.publicId, version, variant.width, variant.format),
              ),
        multipartUploadId:
          multipartSchema.nullable().catch(null).parse(asset.pendingUpload)?.uploadId ?? null,
      },
    };
  },
});

export const assetRecordErased = defineCommand({
  name: 'asset.record-erased',
  summary: 'Record that the files of a photograph are gone, and forget the photograph.',
  input,
  output: input,
  permission: 'assets:process',
  effect: 'write',
  async handler(ctx, { assetId }) {
    // Only a photograph that passed the point of no return can go: the database refuses any other.
    if (!(await queries.media.deleteErased(ctx.tx, assetId))) {
      throw new CommandError('not_found', 'asset');
    }
    ctx.entity('asset', assetId);
    return { assetId };
  },
});
