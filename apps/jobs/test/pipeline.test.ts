/**
 * The image pipeline on real pictures (ADR 0011): every size in two formats,
 * the picture's own shape, a blurred stand-in, and nothing of what the camera
 * wrote into the file.
 */
import { blurSchema } from '@studio/core/site';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeSizes, PipelineRefusal, type Made } from '../src/functions/media/pipeline.ts';
import { cameraJpeg, drawn, topLeft, WRITTEN_BY_THE_CAMERA } from './photos.ts';

const refusalOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (error) {
    return error instanceof PipelineRefusal ? error.failure : `unexpected: ${String(error)}`;
  }
  return 'accepted';
};

describe('a photograph off a camera', () => {
  let original: Buffer;
  let made: Made;

  beforeAll(async () => {
    original = await cameraJpeg(2600, 1733);
    made = await makeSizes(original);
  });

  it('really carries its maker, its owner and where it was taken', async () => {
    const facts = await sharp(original).metadata();
    expect(facts.exif).toBeDefined();
    expect(original.includes(WRITTEN_BY_THE_CAMERA.copyright)).toBe(true);
    expect(original.includes(WRITTEN_BY_THE_CAMERA.artist)).toBe(true);
  });

  it('is measured as it is', () => {
    expect(made.width).toBe(2600);
    expect(made.height).toBe(1733);
  });

  it('becomes every standard width, and its own width as the largest, in AVIF and WebP', async () => {
    expect(made.variants.map((variant) => `${variant.width}.${variant.format}`)).toEqual([
      '480.avif',
      '480.webp',
      '960.avif',
      '960.webp',
      '1600.avif',
      '1600.webp',
      '2400.avif',
      '2400.webp',
    ]);
    for (const variant of made.variants) {
      const facts = await sharp(variant.body).metadata();
      expect(facts.format).toBe(variant.format === 'avif' ? 'heif' : 'webp');
      if (variant.format === 'avif') expect(facts.compression).toBe('av1');
      expect(facts.width).toBe(variant.width);
      expect(facts.height).toBe(variant.height);
      expect(variant.byteSize).toBe(variant.body.length);
      expect(variant.contentType).toBe(`image/${variant.format}`);
    }
  });

  it('keeps its shape in every size', () => {
    for (const variant of made.variants) {
      expect(Math.abs(variant.width / variant.height - 2600 / 1733)).toBeLessThan(0.01);
    }
  });

  it('takes nothing of what the camera wrote into any size: no place, no maker, no name', async () => {
    for (const variant of made.variants) {
      const facts = await sharp(variant.body).metadata();
      expect(facts.exif, `${variant.width}.${variant.format}`).toBeUndefined();
      expect(facts.xmp).toBeUndefined();
      expect(facts.iptc).toBeUndefined();
      for (const written of Object.values(WRITTEN_BY_THE_CAMERA)) {
        expect(variant.body.includes(written), written).toBe(false);
      }
    }
  });

  it('is smaller in every size than the file that was uploaded', () => {
    for (const variant of made.variants) {
      expect(variant.byteSize).toBeLessThan(original.length);
    }
  });

  it('gets a stand-in of a few hundred bytes that is a picture and nothing else', async () => {
    expect(blurSchema.safeParse(made.blur).success).toBe(true);
    expect(made.blur.length).toBeLessThan(1000);
    const standIn = Buffer.from(made.blur.split(',')[1] ?? '', 'base64');
    const facts = await sharp(standIn).metadata();
    expect(facts.width).toBe(16);
    expect(facts.height).toBe(11);
    expect(facts.exif).toBeUndefined();
  });
});

describe('the shape of a picture', () => {
  it('is turned the way the camera was held, and the turn is in the pixels, not in a note', async () => {
    // Stored lying down, with a note that says "turn me a quarter clockwise".
    const sideways = await drawn(300, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const made = await makeSizes(sideways);
    expect([made.width, made.height]).toEqual([200, 300]);
    expect(made.variants.map((variant) => [variant.width, variant.height])).toEqual([
      [200, 300],
      [200, 300],
    ]);

    // Upright, the top-left corner is what was the bottom-left: no red, all the green.
    const webp = made.variants.find((variant) => variant.format === 'webp');
    const corner = await topLeft(webp?.body ?? Buffer.alloc(0));
    expect(corner.red).toBeLessThan(60);
    expect(corner.green).toBeGreaterThan(170);
    expect((await sharp(webp?.body).metadata()).orientation).toBeUndefined();
  });

  it('is never made larger than it is', async () => {
    const small = await makeSizes(await drawn(300, 200).jpeg().toBuffer());
    expect(small.variants.map((variant) => variant.width)).toEqual([300, 300]);
    const medium = await makeSizes(await drawn(1000, 1500).jpeg().toBuffer());
    expect(medium.variants.map((variant) => variant.width)).toEqual([
      480, 480, 960, 960, 1000, 1000,
    ]);
    expect(medium.variants.at(-1)?.height).toBe(1500);
  });
});

describe('other kinds of picture', () => {
  it('keeps the see-through parts of a PNG', async () => {
    const made = await makeSizes(await drawn(600, 400, 4).png().toBuffer());
    for (const variant of made.variants) {
      expect((await sharp(variant.body).metadata()).hasAlpha, variant.format).toBe(true);
    }
  });

  it('accepts a WebP', async () => {
    const made = await makeSizes(await drawn(500, 500).webp().toBuffer());
    expect([made.width, made.height]).toEqual([500, 500]);
  });
});

describe('what the pipeline refuses, whatever the file was announced as', () => {
  it('a file that is not a picture', async () => {
    expect(await refusalOf(makeSizes(Buffer.from('<?php echo "not a photograph"; ?>')))).toBe(
      'not_an_image',
    );
    expect(await refusalOf(makeSizes(Buffer.alloc(0)))).toBe('not_an_image');
    expect(await refusalOf(makeSizes(Buffer.alloc(4096, 1)))).toBe('not_an_image');
  });

  it('a picture of a kind it does not take: a drawing with scripts in it, an animation, a scan', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
    );
    expect(await refusalOf(makeSizes(svg))).toBe('unsupported_format');
    expect(await refusalOf(makeSizes(await drawn(64, 64).gif().toBuffer()))).toBe(
      'unsupported_format',
    );
    expect(await refusalOf(makeSizes(await drawn(64, 64).tiff().toBuffer()))).toBe(
      'unsupported_format',
    );
  });

  it('a photograph that broke off halfway', async () => {
    const whole = await cameraJpeg(1200, 800);
    expect(await refusalOf(makeSizes(whole.subarray(0, Math.floor(whole.length * 0.4))))).toBe(
      'not_an_image',
    );
  });

  it('a picture with more pixels than it will hold in memory', async () => {
    const picture = await drawn(800, 600).jpeg().toBuffer();
    expect(await refusalOf(makeSizes(picture, { maxPixels: 100_000 }))).toBe('too_many_pixels');
    expect(await refusalOf(makeSizes(picture, { maxPixels: 480_000 }))).toBe('accepted');
  });
});
