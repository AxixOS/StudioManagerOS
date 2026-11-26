/**
 * What the image pipeline makes of one uploaded photograph (ADR 0011): its
 * dimensions, a tiny blurred stand-in, and every size in AVIF and WebP.
 *
 * Nothing here touches storage or the database: bytes in, bytes out. So the
 * promises below are tested on real pictures without any of the rest.
 *
 *   - A photograph keeps its shape. It is turned the way its camera says it
 *     was held, and never made larger than it is.
 *   - No size carries the original's metadata: where it was taken, with which
 *     camera, by whom. The original keeps all of it, in the private bucket.
 *   - Colours are converted to sRGB, so they look the same in every browser.
 *   - What is not a JPEG, PNG or WebP picture is refused, whatever it was
 *     announced as.
 */
import {
  MAX_PIXELS,
  widthsFor,
  type Failure,
  type Processed,
  type Variant,
} from '@studio/core/media';
import sharp, { type Metadata, type Sharp } from 'sharp';

/** The pipeline will not process this file, and no retry would change that. */
export class PipelineRefusal extends Error {
  readonly failure: Failure;

  constructor(failure: Failure) {
    super(`The image pipeline refuses this file: ${failure}.`);
    this.name = 'PipelineRefusal';
    this.failure = failure;
  }
}

export interface MadeVariant extends Variant {
  body: Buffer;
  contentType: string;
}

export interface Made extends Omit<Processed, 'variants' | 'pipelineVersion'> {
  variants: MadeVariant[];
}

/** What the file really is, read from its first bytes. What it was announced as is not asked. */
const ACCEPTED = ['jpeg', 'png', 'webp'];

/**
 * How much quality each format is given. AVIF needs fewer bits for the same picture.
 *
 * AVIF's effort is 2, not the encoder's usual 4. At 4, a picture of pure noise
 * (5.6 megapixels, on two processors) took 62 seconds to encode; at 2 it takes
 * 6, for a file of the same size. An ordinary 24-megapixel photograph takes 2
 * to 5 seconds either way, and comes out somewhat larger at 2 but still well
 * below its WebP. So one awkward upload cannot keep the job busy for minutes.
 */
const ENCODERS = {
  avif: (image: Sharp) => image.avif({ quality: 52, effort: 2 }),
  webp: (image: Sharp) => image.webp({ quality: 78, effort: 4 }),
} as const;

/** The longer side of the stand-in, in pixels. Stretched over the picture's place, it is a blur. */
const BLUR_PIXELS = 16;

export interface Limits {
  /** A picture with more pixels is refused rather than held in memory. */
  maxPixels: number;
}

/**
 * What a file really is and how large it is, the way it is meant to be seen.
 * Refuses what is not a JPEG, PNG or WebP picture, or has too many pixels.
 */
export async function inspect(
  original: Buffer,
  limits: Limits = { maxPixels: MAX_PIXELS },
): Promise<{ width: number; height: number }> {
  let facts: Metadata;
  try {
    // Only the file's header is read here, so even a picture that is far too large costs nothing.
    facts = await sharp(original, { limitInputPixels: false }).metadata();
  } catch {
    throw new PipelineRefusal('not_an_image');
  }
  if (!ACCEPTED.includes(facts.format)) throw new PipelineRefusal('unsupported_format');
  if (facts.width * facts.height > limits.maxPixels) throw new PipelineRefusal('too_many_pixels');

  // Orientations 5 to 8 mean the camera was held on its side: width and height swap.
  const sideways = (facts.orientation ?? 1) >= 5;
  return {
    width: sideways ? facts.height : facts.width,
    height: sideways ? facts.width : facts.height,
  };
}

/** The tiny blurred stand-in, as a data URI, from an upright picture. */
export async function standInOf(upright: Sharp): Promise<string> {
  const standIn = await upright
    .clone()
    .resize({ width: BLUR_PIXELS, height: BLUR_PIXELS, fit: 'inside' })
    .webp({ quality: 40 })
    .toBuffer();
  return `data:image/webp;base64,${standIn.toString('base64')}`;
}

export async function makeSizes(
  original: Buffer,
  limits: Limits = { maxPixels: MAX_PIXELS },
): Promise<Made> {
  const input = (): Sharp =>
    sharp(original, { limitInputPixels: limits.maxPixels, failOn: 'error' });
  const { width, height } = await inspect(original, limits);

  try {
    // One decoded picture, turned upright; every size is made from a copy of it.
    const upright = input().rotate();
    const variants: MadeVariant[] = [];
    for (const target of widthsFor(width)) {
      for (const [format, encode] of Object.entries(ENCODERS) as [
        keyof typeof ENCODERS,
        (image: Sharp) => Sharp,
      ][]) {
        const { data, info } = await encode(
          upright.clone().resize({ width: target, withoutEnlargement: true }),
        ).toBuffer({ resolveWithObject: true });
        variants.push({
          format,
          width: info.width,
          height: info.height,
          byteSize: data.length,
          body: data,
          contentType: `image/${format}`,
        });
      }
    }

    return { width, height, blur: await standInOf(upright), variants };
  } catch (error) {
    if (error instanceof PipelineRefusal) throw error;
    // The first bytes said "picture" and the rest could not be read: a damaged or truncated file.
    throw new PipelineRefusal('not_an_image');
  }
}
