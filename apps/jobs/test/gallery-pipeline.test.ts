/**
 * The gallery side of the image pipeline on real pictures (ADR 0054): clean
 * sizes, proofs that really carry the studio's name, the JPEG for the web
 * download, and nothing of what the camera wrote into the file.
 */
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  makeGallerySizes,
  watermarkSvg,
  type MadeGallery,
} from '../src/functions/media/gallery-pipeline.ts';
import { cameraJpeg, WRITTEN_BY_THE_CAMERA } from './photos.ts';

/** How far two pictures of the same size are apart, per pixel and channel, in a band of rows. */
async function difference(a: Buffer, b: Buffer, rows: [number, number]): Promise<number> {
  const read = (picture: Buffer) =>
    sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [left, right] = await Promise.all([read(a), read(b)]);
  const { width, channels } = left.info;
  let sum = 0;
  let count = 0;
  for (let y = rows[0]; y < rows[1]; y++) {
    for (let x = 0; x < width * channels; x++) {
      const index = y * width * channels + x;
      sum += Math.abs((left.data[index] ?? 0) - (right.data[index] ?? 0));
      count++;
    }
  }
  return sum / count;
}

describe('a gallery photograph off a camera', () => {
  let original: Buffer;
  let made: MadeGallery;
  const body = (kind: string, width?: number): Buffer => {
    const found = made.sizes.find(
      (each) =>
        each.size.kind === kind &&
        (width === undefined || ('width' in each.size && each.size.width === width)),
    );
    if (found === undefined) throw new Error(`No ${kind} ${String(width)}.`);
    return found.body;
  };

  beforeAll(async () => {
    original = await cameraJpeg(3000, 2000);
    made = await makeGallerySizes(original, 'Harbour Light Studio');
  });

  it('is made into clean sizes, proofs and one JPEG for the web download', () => {
    expect(made.width).toBe(3000);
    expect(made.height).toBe(2000);
    expect(
      made.sizes.map((each) => [each.size.kind, each.width, each.height, each.contentType]),
    ).toEqual([
      ['show', 480, 320, 'image/webp'],
      ['show', 1600, 1067, 'image/webp'],
      ['show', 2400, 1600, 'image/webp'],
      ['proof', 480, 320, 'image/webp'],
      ['proof', 1600, 1067, 'image/webp'],
      ['web', 2400, 1600, 'image/jpeg'],
    ]);
    expect(made.blur).toMatch(/^data:image\/webp;base64,/);
  });

  it('carries the studio’s name across every part of a proof, and not on a clean size', async () => {
    const clean = body('show', 1600);
    const proof = body('proof', 1600);
    // The top, the middle and the bottom of the picture: the mark cannot be cropped away.
    for (const rows of [
      [0, 200],
      [433, 633],
      [867, 1067],
    ] as [number, number][]) {
      expect(await difference(clean, proof, rows)).toBeGreaterThan(4);
    }
    // Two encodings of the clean picture are as good as the same: the mark is what differs.
    const again = await sharp(original)
      .rotate()
      .resize({ width: 1600 })
      .webp({ quality: 78 })
      .toBuffer();
    expect(await difference(clean, again, [433, 633])).toBeLessThan(2);
  });

  it('keeps nothing the camera wrote, in any size', async () => {
    for (const each of made.sizes) {
      const facts = await sharp(each.body).metadata();
      expect(facts.exif, each.size.kind).toBeUndefined();
      expect(each.body.includes(WRITTEN_BY_THE_CAMERA.copyright)).toBe(false);
      expect(each.body.includes(WRITTEN_BY_THE_CAMERA.artist)).toBe(false);
    }
  });
});

describe('the watermark', () => {
  it('writes a studio’s name as text, never as markup', () => {
    const svg = watermarkSvg(400, 300, 'Anna & <Ben>');
    expect(svg).toContain('Anna &#38; &#60;Ben&#62;');
    expect(svg).not.toContain('<Ben>');
  });

  it('says PROOF when the studio has no name yet', () => {
    expect(watermarkSvg(400, 300, '  ')).toContain('>PROOF<');
  });
});
