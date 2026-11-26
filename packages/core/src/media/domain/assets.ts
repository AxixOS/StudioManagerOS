/**
 * The rules about an uploaded file that need no database and no storage: what
 * may be uploaded, how a large file is cut into parts, where a file lies, and
 * which sizes the image pipeline makes of it (ADR 0011, ADR 0033).
 *
 * Pure, so the browser, the commands and the jobs all read the same numbers.
 */
import { z } from 'zod';
import { blurSchema, PICTURE_FORMATS, type Picture } from '../../site/domain/media.ts';

const MIB = 1024 * 1024;

/** What a studio may upload as a photograph. The pipeline checks what the file really is. */
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type UploadType = (typeof UPLOAD_TYPES)[number];

/** The largest file accepted. A camera's largest JPEG is well below it. */
export const MAX_UPLOAD_BYTES = 100 * MIB;
/** From this size on a file goes in parts, so a dropped connection costs one part and not the file. */
export const MULTIPART_FROM_BYTES = 16 * MIB;
/** The size of each part but the last. The store's own minimum is 5 MiB. */
export const PART_BYTES = 8 * MIB;
/** A picture with more pixels than this is refused rather than held in memory. */
export const MAX_PIXELS = 120_000_000;

export const fileNameSchema = z
  .string()
  .trim()
  .min(1, 'file_name_missing')
  .max(255, 'file_name_too_long')
  // A name is shown, never used as a path. Control characters have no business in it.
  .refine((name) => {
    for (let index = 0; index < name.length; index++) {
      const code = name.charCodeAt(index);
      if (code < 32 || code === 127) return false;
    }
    return true;
  }, 'file_name_invalid');

export const uploadSchema = z.strictObject({
  fileName: fileNameSchema,
  contentType: z.enum(UPLOAD_TYPES, 'type_not_supported'),
  byteSize: z.int().min(1, 'file_empty').max(MAX_UPLOAD_BYTES, 'file_too_large'),
});
export type Upload = z.infer<typeof uploadSchema>;

/** The size of each part of the upload, or `null` for a file that goes in one piece. */
export const partSizeFor = (byteSize: number): number | null =>
  byteSize >= MULTIPART_FROM_BYTES ? PART_BYTES : null;

export const partCountFor = (byteSize: number): number => {
  const partSize = partSizeFor(byteSize);
  return partSize === null ? 1 : Math.ceil(byteSize / partSize);
};

/** What the browser reports of a finished multipart upload. */
export const multipartSchema = z.strictObject({
  uploadId: z.string().min(1).max(300),
  parts: z
    .array(
      z.strictObject({
        number: z.int().min(1).max(10_000),
        etag: z.string().min(1).max(100),
      }),
    )
    .min(1)
    .max(10_000),
});
export type Multipart = z.infer<typeof multipartSchema>;

/** Whether the parts are exactly the ones a file of this size is cut into: 1, 2, 3 … with none missing. */
export function partsAreComplete(byteSize: number, parts: Multipart['parts']): boolean {
  return (
    parts.length === partCountFor(byteSize) &&
    parts.every((part, index) => part.number === index + 1)
  );
}

/**
 * Where the untouched file lies in the private bucket. Made from ids, never
 * from the file's name: a name can hold a client's name, and a key ends up in
 * logs.
 */
export const originalKey = (studioId: string, assetId: string): string =>
  `studios/${studioId}/assets/${assetId}/original`;

/**
 * How long a removed photograph can still be put back (Matt, 15 Nov 2026: a
 * week). After that its files are erased for good (ADR 0035).
 */
export const KEEP_REMOVED_DAYS = 7;

/**
 * An upload that has not arrived after this long never will: the last address
 * it could be sent to stopped working two hours after the upload began.
 */
export const GIVE_UP_UPLOAD_HOURS = 24;

/**
 * A photograph that is still there this long after its erasing began was not
 * erased: storage was away for longer than the job tries. The job is told again.
 */
export const ERASE_AGAIN_AFTER_HOURS = 24;

const HOUR_MS = 60 * 60 * 1000;

/** When a photograph that was removed at `removedAt` is erased for good. */
export const erasedAfter = (removedAt: Date): Date =>
  new Date(removedAt.getTime() + KEEP_REMOVED_DAYS * 24 * HOUR_MS);

/**
 * What is overdue at `now`: removed before the first moment, begun before
 * the second and never arrived, or marked for erasing before the third and
 * still there.
 */
export const overdueAt = (
  now: Date,
): { removedBefore: Date; begunBefore: Date; markedBefore: Date } => ({
  removedBefore: new Date(now.getTime() - KEEP_REMOVED_DAYS * 24 * HOUR_MS),
  begunBefore: new Date(now.getTime() - GIVE_UP_UPLOAD_HOURS * HOUR_MS),
  markedBefore: new Date(now.getTime() - ERASE_AGAIN_AFTER_HOURS * HOUR_MS),
});

/**
 * The edition of the image pipeline. It is part of every derivative's address,
 * so a derivative never changes under an address and can be cached for good;
 * a new edition writes new addresses.
 */
export const PIPELINE_VERSION = 1;

/** The widths the pipeline makes, in pixels. A picture is never made larger than it is. */
export const VARIANT_WIDTHS = [480, 960, 1600, 2400] as const;

/**
 * The widths to make of a picture that is `width` pixels wide: every standard
 * width it can fill, and its own width if that is smaller than the largest.
 */
export function widthsFor(width: number): number[] {
  const largest = VARIANT_WIDTHS[VARIANT_WIDTHS.length - 1] ?? width;
  const fitting = VARIANT_WIDTHS.filter((candidate) => candidate <= width);
  return width < largest && !fitting.includes(width as (typeof fitting)[number])
    ? [...fitting, width]
    : fitting;
}

/** Where one size of a picture lies in the public bucket, under the picture's public name. */
export const variantPath = (
  publicId: string,
  pipelineVersion: number,
  width: number,
  format: string,
): string => `${publicId}/${pipelineVersion}/${width}.${format}`;

/** One size the pipeline made, as the database keeps it. */
export const variantSchema = z.strictObject({
  format: z.enum(PICTURE_FORMATS),
  width: z.int().min(1).max(30_000),
  height: z.int().min(1).max(30_000),
  byteSize: z.int().min(1),
});
export type Variant = z.infer<typeof variantSchema>;

export const processedSchema = z.strictObject({
  width: z.int().min(1).max(30_000),
  height: z.int().min(1).max(30_000),
  blur: blurSchema,
  variants: z.array(variantSchema).min(1).max(40),
  pipelineVersion: z.int().min(1),
});
export type Processed = z.infer<typeof processedSchema>;

/** Why the pipeline refuses a file. The studio is told in its own language. */
export const FAILURES = [
  /** Nothing arrived in storage. */
  'missing_file',
  /** What arrived is not as large as was announced. */
  'size_mismatch',
  /** The file is not a picture, or it is damaged. */
  'not_an_image',
  /** A picture, but not a kind this pipeline accepts. */
  'unsupported_format',
  'too_many_pixels',
  /** Nothing is wrong with the file: the pipeline itself failed, every time it tried. */
  'not_processed',
] as const;
export type Failure = (typeof FAILURES)[number];

/** What a page needs to show an uploaded picture, from what the database keeps of it. */
export function pictureOf(asset: {
  publicId: string;
  width: number | null;
  height: number | null;
  blur: string | null;
  variants: unknown;
  pipelineVersion: number | null;
}): Picture | undefined {
  const variants = z.array(variantSchema).safeParse(asset.variants);
  if (
    asset.width === null ||
    asset.height === null ||
    asset.blur === null ||
    asset.pipelineVersion === null ||
    !variants.success ||
    variants.data.length === 0
  ) {
    return undefined;
  }
  const version = asset.pipelineVersion;
  return {
    width: asset.width,
    height: asset.height,
    blur: asset.blur,
    variants: variants.data.map((variant) => ({
      format: variant.format,
      width: variant.width,
      path: variantPath(asset.publicId, version, variant.width, variant.format),
    })),
  };
}
