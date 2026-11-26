/**
 * The steps the media tests repeat: an upload that has begun, and a photograph
 * that went through the pipeline the way the jobs app records it.
 */
import { commands } from '../src/commands.ts';
import type { Processed } from '../src/media/domain/index.ts';
import type { BlockOf, Image } from '../src/site/domain/index.ts';
import { asSystem, sampleBlocks } from '../src/testing/index.ts';
import type { SiteHarness } from './site-helpers.ts';

export const MIB = 1024 * 1024;

export const photo = {
  fileName: 'north-window.jpg',
  contentType: 'image/jpeg',
  byteSize: 3 * MIB,
} as const;

export const processed: Processed = {
  width: 3000,
  height: 2000,
  blur: 'data:image/webp;base64,UklGRg==',
  pipelineVersion: 1,
  variants: [
    { format: 'avif', width: 960, height: 640, byteSize: 31_000 },
    { format: 'webp', width: 960, height: 640, byteSize: 47_000 },
    { format: 'webp', width: 2400, height: 1600, byteSize: 210_000 },
  ],
};

/** The jobs app, acting in a studio. */
export const jobs = (studio: SiteHarness) => asSystem('jobs', studio.studioId);

/** The output of a command that must run and not become a proposal. */
export async function run<Output>(
  work: Promise<{ status: string; output?: Output }>,
): Promise<Output> {
  const result = await work;
  if (result.status !== 'done') throw new Error('The command did not run.');
  return result.output as Output;
}

/** An upload that has begun: recorded, with nothing in storage yet. */
export const begin = (studio: SiteHarness, file: Record<string, unknown> = photo) =>
  run(studio.kernel.run(commands.asset.beginUpload, file as typeof photo, studio.owner));

/** A photograph that arrived and went through the pipeline, as the jobs app would record it. */
export async function readyPhoto(studio: SiteHarness, alt: string | null = 'A north window') {
  const { assetId } = await begin(studio);
  await run(
    studio.kernel.run(commands.asset.completeUpload, { assetId, multipart: null }, studio.owner),
  );
  await run(
    studio.kernel.run(commands.asset.recordProcessed, { assetId, ...processed }, jobs(studio)),
  );
  if (alt !== null) {
    await run(studio.kernel.run(commands.asset.describe, { assetId, alt }, studio.owner));
  }
  const { asset } = await run(studio.kernel.run(commands.asset.get, { assetId }, studio.owner));
  return asset;
}

/** A gallery block with the id `work`. */
export const gallery = (images: Image[] = sampleBlocks.portfolio.images): BlockOf<'portfolio'> => ({
  ...sampleBlocks.portfolio,
  id: 'work',
  images,
});
