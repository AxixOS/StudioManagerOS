/**
 * The three commands the image pipeline uses (ADR 0007: commands write facts,
 * jobs act on them). Only the `jobs` system actor holds `assets:process`, so no
 * person, assistant or client can mark a file as processed.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { pictureRefSchema } from '../../site/domain/media.ts';
import { FAILURES, multipartSchema, processedSchema } from '../domain/assets.ts';

const input = z.strictObject({ assetId: z.uuid() });

/** Everything the pipeline needs to know about one file, loaded inside the studio's context. */
export const assetProcessingJob = defineCommand({
  name: 'asset.processing-job',
  summary: 'Load what the image pipeline needs to process one photograph.',
  input,
  output: z.strictObject({
    assetId: z.uuid(),
    /** `false` when there is nothing to do any more: already processed, refused, or removed. */
    pending: z.boolean(),
    publicId: pictureRefSchema,
    originalKey: z.string(),
    contentType: z.string(),
    byteSize: z.int(),
    /** A multipart upload that storage still has to join. */
    multipart: multipartSchema.nullable(),
    /** site: public sizes; gallery: private sizes and proofs (ADR 0054). */
    purpose: z.enum(['site', 'gallery']),
    /** What a gallery's proofs are marked with: the studio's name. */
    watermark: z.string(),
  }),
  permission: 'assets:process',
  effect: 'read',
  async handler(ctx, { assetId }) {
    const asset = await queries.media.findAsset(ctx.tx, assetId);
    if (asset === undefined) throw new CommandError('not_found', 'asset');
    const studio =
      asset.purpose === 'gallery'
        ? await queries.studios.currentStudio(ctx.tx, ctx.studioId)
        : undefined;
    return {
      assetId: asset.id,
      pending: asset.status === 'processing' && asset.deletedAt === null,
      purpose: asset.purpose,
      watermark: studio?.name ?? '',
      publicId: asset.publicId,
      originalKey: asset.originalKey,
      contentType: asset.contentType,
      byteSize: asset.byteSize,
      multipart: multipartSchema.nullable().catch(null).parse(asset.pendingUpload),
    };
  },
});

export const assetRecordProcessed = defineCommand({
  name: 'asset.record-processed',
  summary: 'Record what the image pipeline measured and made of a photograph.',
  input: input.extend(processedSchema.shape),
  output: input,
  permission: 'assets:process',
  effect: 'write',
  // The audit entry says which file and how many sizes; the placeholder is of no use to a reader.
  redact: ({ assetId, width, height, variants, pipelineVersion }) => ({
    assetId,
    width,
    height,
    variants: variants.length,
    pipelineVersion,
  }),
  async handler(ctx, { assetId, ...result }) {
    const recorded = await queries.media.recordProcessed(ctx.tx, assetId, result, ctx.now);
    if (recorded === undefined) throw new CommandError('not_found', 'asset');
    ctx.entity('asset', recorded.id);
    return { assetId: recorded.id };
  },
});

export const assetRecordFailure = defineCommand({
  name: 'asset.record-failure',
  summary: 'Record that the image pipeline refused a photograph, and why.',
  input: input.extend({ failure: z.enum(FAILURES) }),
  output: input,
  permission: 'assets:process',
  effect: 'write',
  async handler(ctx, { assetId, failure }) {
    const recorded = await queries.media.recordFailure(ctx.tx, assetId, failure, ctx.now);
    if (recorded === undefined) throw new CommandError('not_found', 'asset');
    ctx.entity('asset', recorded.id);
    return { assetId: recorded.id };
  },
});
