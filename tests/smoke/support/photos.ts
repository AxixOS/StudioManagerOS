/**
 * Photographs for the smoke tests. No picture of a real person or place is ever
 * in the repository, so each one is made here from one of the demo studios'
 * drawn landscapes, and given what a camera writes into a file: its maker, its
 * owner and the place it was taken. That is what the image pipeline must leave
 * behind.
 */
import { fileURLToPath } from 'node:url';
import type { DemoMediaName } from '@studio/core/site';
import sharp, { type Sharp } from 'sharp';

/** What a camera and its owner write into a photograph: who, with what, and where. */
export const WRITTEN_BY_THE_CAMERA = {
  maker: 'Testcam Optical',
  copyright: 'Sample Studio, all rights reserved',
  artist: 'Olive Owner',
};

/** One of the drawn landscapes, as pixels of exactly this size. */
function drawn(picture: DemoMediaName, width: number, height: number): Sharp {
  const file = fileURLToPath(
    new URL(`../../../apps/web/public/demo-media/${picture}.svg`, import.meta.url),
  );
  // Drawn at twice the usual sharpness, so the larger sizes are not soft.
  return sharp(file, { density: 144 }).resize(width, height, { fit: 'cover' });
}

/** A JPEG as it comes off a camera: with its maker, its owner and the place it was taken. */
export function cameraJpeg(
  width: number,
  height: number,
  picture: DemoMediaName = 'coast-landscape',
): Promise<Buffer> {
  return drawn(picture, width, height)
    .jpeg({ quality: 88 })
    .withExif({
      IFD0: {
        Make: WRITTEN_BY_THE_CAMERA.maker,
        Model: 'T-1',
        Copyright: WRITTEN_BY_THE_CAMERA.copyright,
        Artist: WRITTEN_BY_THE_CAMERA.artist,
      },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '48/1 12/1 30/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '16/1 22/1 15/1',
      },
    })
    .toBuffer();
}

/**
 * A PNG that was saved without compression, of at least `bytes` bytes: what a
 * large export from an editing program looks like to an upload.
 */
export function largePng(
  bytes: number,
  picture: DemoMediaName = 'harbour-landscape',
): Promise<Buffer> {
  const width = 2500;
  const height = Math.ceil(bytes / (width * 3)) + 1;
  return drawn(picture, width, height).removeAlpha().png({ compressionLevel: 0 }).toBuffer();
}

/** What a stored picture really is: its format, its size, and whether anything was written into it. */
export async function factsOf(
  picture: Buffer,
): Promise<{ format: string; width: number; height: number; hasExif: boolean }> {
  const facts = await sharp(picture).metadata();
  return {
    format: facts.format === 'heif' ? 'avif' : facts.format,
    width: facts.width,
    height: facts.height,
    hasExif: facts.exif !== undefined,
  };
}
