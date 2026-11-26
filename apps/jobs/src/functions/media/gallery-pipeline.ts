/**
 * What the image pipeline makes of a gallery photograph (ADR 0054): clean
 * WebP sizes to show, proofs with the studio's name written across them, and
 * a JPEG of 2400 px for the `web` download. All of them go to the private
 * bucket; none carries the original's metadata.
 *
 * Bytes in, bytes out, like `makeSizes`: nothing here touches storage.
 */
import { gallerySizesFor, type GallerySize } from '@studio/core/galleries';
import { MAX_PIXELS } from '@studio/core/media';
import sharp, { type Sharp } from 'sharp';
import { inspect, PipelineRefusal, standInOf, type Made } from './pipeline.ts';

export interface MadeGallerySize {
  size: GallerySize;
  width: number;
  height: number;
  body: Buffer;
  contentType: string;
}

export interface MadeGallery extends Omit<Made, 'variants'> {
  sizes: MadeGallerySize[];
}

const escapeXml = (text: string): string =>
  text.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The watermark for a picture of this size: the studio's name, repeated in
 * rows across it at an angle, light with a dark edge, so it shows on any
 * photograph and cannot be cropped away.
 */
export function watermarkSvg(width: number, height: number, text: string): string {
  const label = escapeXml(text.trim() === '' ? 'PROOF' : text.trim());
  const size = Math.max(14, Math.round(Math.min(width, height) / 14));
  // A bold letter is about 0.62 of the font size wide; a name follows the last after a short gap.
  const along = size * (label.length * 0.62 + 2.5);
  const step = size * 3;
  const rows: string[] = [];
  // Rows reach past every corner, so the rotated pattern covers the whole picture.
  const reach = Math.ceil(Math.hypot(width, height));
  for (let y = -reach; y < reach; y += step) {
    // Every other row starts half a name later, so the names stand like bricks.
    const shift = Math.round(y / step) % 2 === 0 ? 0 : along / 2;
    for (let x = -reach - shift; x < reach; x += along) {
      rows.push(`<text x="${x}" y="${y}">${label}</text>`);
    }
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<g transform="translate(${width / 2} ${height / 2}) rotate(-30)"`,
    ` font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${size}" font-weight="700"`,
    ` fill="#ffffff" fill-opacity="0.42" stroke="#000000" stroke-opacity="0.28" stroke-width="${Math.max(1, size / 18)}">`,
    ...rows,
    '</g></svg>',
  ].join('');
}

const encodeWebp = (image: Sharp) => image.webp({ quality: 78, effort: 4 });

export async function makeGallerySizes(
  original: Buffer,
  watermark: string,
  limits = { maxPixels: MAX_PIXELS },
): Promise<MadeGallery> {
  // The same checks, the same upright picture and the same stand-in as a website photograph.
  const shown = await inspect(original, limits);
  const input = (): Sharp =>
    sharp(original, { limitInputPixels: limits.maxPixels, failOn: 'error' }).rotate();
  try {
    const blur = await standInOf(input());
    const sizes: MadeGallerySize[] = [];
    for (const size of gallerySizesFor(shown.width)) {
      const target = size.kind === 'web' ? Math.min(2400, shown.width) : size.width;
      let image = input().resize({ width: target, withoutEnlargement: true });
      if (size.kind === 'proof') {
        // Resized first, so the mark is drawn at the size it is seen at.
        // Kept as raw pixels in between, so the picture is encoded once, after the mark.
        const resized = await image.raw().toBuffer({ resolveWithObject: true });
        const { width, height, channels } = resized.info;
        image = sharp(resized.data, { raw: { width, height, channels } }).composite([
          {
            input: Buffer.from(watermarkSvg(resized.info.width, resized.info.height, watermark)),
            blend: 'over',
          },
        ]);
      }
      const { data, info } = await (
        size.kind === 'web' ? image.jpeg({ quality: 88, mozjpeg: true }) : encodeWebp(image)
      ).toBuffer({ resolveWithObject: true });
      sizes.push({
        size,
        width: info.width,
        height: info.height,
        body: data,
        contentType: size.kind === 'web' ? 'image/jpeg' : 'image/webp',
      });
    }
    return { width: shown.width, height: shown.height, blur, sizes };
  } catch (error) {
    if (error instanceof PipelineRefusal) throw error;
    throw new PipelineRefusal('not_an_image');
  }
}
