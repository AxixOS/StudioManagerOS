/**
 * The two steps of an upload that the application takes part in (ADR 0011).
 * In between, the browser sends the file straight to storage: no command and
 * no web server ever carries it.
 *
 *   begin     records the file and says where it will lie
 *   complete  the browser says it is there; the image pipeline is told
 *
 * Neither of them talks to storage. Turning the answer of `begin` into signed
 * addresses is the front door's job, and whether the file really arrived is
 * found out by the pipeline, which has retries.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand, publicToken, uuidv7 } from '../../kernel/index.ts';
import {
  multipartSchema,
  originalKey,
  partsAreComplete,
  partSizeFor,
  UPLOAD_TYPES,
  uploadSchema,
} from '../domain/assets.ts';
import { altSchema } from '../../site/domain/media.ts';
import { assetDto, toAssetDto } from './dto.ts';

export const assetBeginUpload = defineCommand({
  name: 'asset.begin-upload',
  summary: 'Record a photograph that is about to be uploaded, and say where it will be stored.',
  input: uploadSchema.extend({
    /** What it shows, if that is already known: a picture taken over from a site that described it. */
    alt: altSchema.nullable().optional(),
  }),
  output: z.strictObject({
    assetId: z.uuid(),
    /** Where in the private bucket the browser must put the file. */
    key: z.string(),
    contentType: z.enum(UPLOAD_TYPES),
    byteSize: z.int(),
    /** The size of each part, or `null` for a file that goes in one piece. */
    partSize: z.int().nullable(),
  }),
  permission: 'media:upload',
  effect: 'write',
  async handler(ctx, input) {
    // The id is made here, because the file's place in storage is made from it.
    const id = uuidv7(ctx.now);
    const asset = await queries.media.insertAsset(ctx.tx, {
      id,
      studioId: ctx.studioId,
      publicId: publicToken(),
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.byteSize,
      originalKey: originalKey(ctx.studioId, id),
      alt: input.alt ?? null,
      createdByType: ctx.actor.kind,
      createdById: actorId(ctx.actor),
    });
    ctx.entity('asset', asset.id);
    return {
      assetId: asset.id,
      key: asset.originalKey,
      contentType: input.contentType,
      byteSize: asset.byteSize,
      partSize: partSizeFor(asset.byteSize),
    };
  },
});

export const assetCompleteUpload = defineCommand({
  name: 'asset.complete-upload',
  summary: 'Say that an uploaded photograph is in storage, so that its sizes are made.',
  input: z.strictObject({
    assetId: z.uuid(),
    /** For a file that went in parts: which upload, and the parts as storage confirmed them. */
    multipart: multipartSchema.nullable(),
  }),
  output: assetDto,
  permission: 'media:upload',
  effect: 'write',
  // The audit entry says which file; the list of parts is of no use to a reader.
  redact: (input) => ({ assetId: input.assetId, parts: input.multipart?.parts.length ?? 0 }),
  async handler(ctx, input) {
    const asset = await queries.media.findAsset(ctx.tx, input.assetId);
    if (asset === undefined || asset.deletedAt !== null) {
      throw new CommandError('not_found', 'asset');
    }
    if (asset.status !== 'uploading') throw new CommandError('conflict', 'not_uploading');

    // Which way a file goes was decided by its size when the upload began.
    const inParts = partSizeFor(asset.byteSize) !== null;
    if (inParts !== (input.multipart !== null)) throw new CommandError('conflict', 'wrong_upload');
    if (input.multipart !== null && !partsAreComplete(asset.byteSize, input.multipart.parts)) {
      throw new CommandError('conflict', 'parts_incomplete');
    }

    const uploaded = await queries.media.markUploaded(ctx.tx, asset.id, input.multipart, ctx.now);
    // Two confirmations at the same moment: the second finds the upload already closed.
    if (uploaded === undefined) throw new CommandError('conflict', 'not_uploading');
    await ctx.emit('asset/uploaded', { studioId: ctx.studioId, assetId: asset.id });
    ctx.entity('asset', asset.id);
    return toAssetDto(uploaded);
  },
});
