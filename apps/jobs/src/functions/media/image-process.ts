import { commands, parseEvent } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import { gallerySizeKey } from '@studio/core/galleries';
import { PIPELINE_VERSION, variantPath, type Failure, type Variant } from '@studio/core/media';
import { wasRefused } from '@studio/storage';
import type { Container } from '../../container.ts';
import { makeGallerySizes } from './gallery-pipeline.ts';
import { makeSizes, PipelineRefusal } from './pipeline.ts';

/**
 * A derivative never changes under its address: the address holds the
 * picture's public name and the edition of the pipeline. So a browser and a
 * CDN may keep it for good.
 */
export const KEEP_FOR_GOOD = 'public, max-age=31536000, immutable';

/**
 * A gallery's sizes are private: a browser keeps one for the hour its signed
 * address lasts, and nothing in between keeps it at all.
 */
export const KEEP_PRIVATELY = 'private, max-age=3600';

type Deps = Pick<Container, 'kernel' | 'storage'>;

export interface UploadedFile {
  studioId: string;
  assetId: string;
}

export type Outcome =
  | { outcome: 'skipped' }
  | { outcome: 'refused'; failure: Failure }
  | { outcome: 'ready'; sizes: number };

const asJobs = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

/**
 * Makes the sizes of one uploaded photograph.
 *
 * It holds no business logic (ADR 0007, ADR 0020): it asks one command what
 * to do, does the work that needs storage and a processor, and records the
 * result through another command, all as `system:jobs` inside the studio's
 * context.
 *
 * Every step can be repeated. Joining the parts is skipped once the file is
 * there, each size is written to an address of its own, and a file that is no
 * longer waiting is left alone.
 */
export async function processUpload(
  c: Deps,
  { studioId, assetId }: UploadedFile,
): Promise<Outcome> {
  const jobs = asJobs(studioId);
  const loaded = await c.kernel.run(commands.asset.processingJob, { assetId }, jobs);
  if (loaded.status !== 'done') throw new Error('Loading a file must not need approval.');
  const file = loaded.output;
  // Already processed, refused or removed: there is nothing left to do.
  if (!file.pending) return { outcome: 'skipped' };

  const refuse = async (failure: Failure): Promise<Outcome> => {
    await c.kernel.run(commands.asset.recordFailure, { assetId, failure }, jobs);
    return { outcome: 'refused', failure };
  };

  // A large file arrived in parts, and storage joins them when it is told which.
  if (
    file.multipart !== null &&
    (await c.storage.head('originals', file.originalKey)) === undefined
  ) {
    try {
      await c.storage.completeMultipartUpload({
        bucket: 'originals',
        key: file.originalKey,
        ...file.multipart,
      });
    } catch (error) {
      // Storage says the parts are not what was uploaded. No retry will change that.
      if (wasRefused(error)) return refuse('missing_file');
      throw error;
    }
  }

  const stored = await c.storage.head('originals', file.originalKey);
  if (stored === undefined) return refuse('missing_file');
  if (stored.size !== file.byteSize) return refuse('size_mismatch');
  const original = await c.storage.get('originals', file.originalKey);
  if (original === undefined) return refuse('missing_file');

  if (file.purpose === 'gallery') {
    let gallery;
    try {
      gallery = await makeGallerySizes(original, file.watermark);
    } catch (error) {
      if (error instanceof PipelineRefusal) return refuse(error.failure);
      throw error;
    }
    for (const made of gallery.sizes) {
      await c.storage.put({
        bucket: 'originals',
        key: gallerySizeKey(file.publicId, PIPELINE_VERSION, made.size),
        body: made.body,
        contentType: made.contentType,
        cacheControl: KEEP_PRIVATELY,
      });
    }
    // The clean sizes to show are what the database records; proofs and the download follow from them.
    const variants: Variant[] = gallery.sizes.flatMap((made) =>
      made.size.kind === 'show'
        ? [
            {
              format: 'webp' as const,
              width: made.width,
              height: made.height,
              byteSize: made.body.length,
            },
          ]
        : [],
    );
    await c.kernel.run(
      commands.asset.recordProcessed,
      {
        assetId,
        width: gallery.width,
        height: gallery.height,
        blur: gallery.blur,
        variants,
        pipelineVersion: PIPELINE_VERSION,
      },
      jobs,
    );
    return { outcome: 'ready', sizes: gallery.sizes.length };
  }

  let made;
  try {
    made = await makeSizes(original);
  } catch (error) {
    if (error instanceof PipelineRefusal) return refuse(error.failure);
    throw error;
  }

  for (const variant of made.variants) {
    await c.storage.put({
      bucket: 'derivatives',
      key: variantPath(file.publicId, PIPELINE_VERSION, variant.width, variant.format),
      body: variant.body,
      contentType: variant.contentType,
      cacheControl: KEEP_FOR_GOOD,
    });
  }

  await c.kernel.run(
    commands.asset.recordProcessed,
    {
      assetId,
      width: made.width,
      height: made.height,
      blur: made.blur,
      variants: made.variants.map(({ format, width, height, byteSize }) => ({
        format,
        width,
        height,
        byteSize,
      })),
      pipelineVersion: PIPELINE_VERSION,
    },
    jobs,
  );
  return { outcome: 'ready', sizes: made.variants.length };
}

/**
 * Every retry failed, for a reason that is ours: storage was down, or the
 * processor crashed. The studio is told, so the photograph does not wait for ever.
 */
export async function giveUp(c: Deps, { studioId, assetId }: UploadedFile): Promise<void> {
  await c.kernel.run(
    commands.asset.recordFailure,
    { assetId, failure: 'not_processed' },
    asJobs(studioId),
  );
}

/** A photograph arrived in storage. Make its sizes. */
export const imageProcess = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'image.process',
      name: 'Make the sizes of an uploaded photograph',
      triggers: [{ event: 'asset/uploaded' }],
      retries: 3,
      // Once per file. Whether there is anything to do is decided by the file's own state.
      idempotency: 'event.data.assetId',
      // One studio's eight hundred wedding photographs cannot hold up another studio's upload.
      concurrency: { key: 'event.data.studioId', limit: 4 },
      onFailure: ({ event }) => giveUp(c, parseEvent('asset/uploaded', event.data.event.data)),
    },
    ({ event }) => processUpload(c, parseEvent('asset/uploaded', event.data)),
  );
