/**
 * A picture inside a block.
 *
 * A block stores a reference and the words that describe the picture, never an
 * address or a size: those are worked out when the page is rendered. There are
 * two sources:
 *
 *   demo     one of the abstract landscapes drawn by a script, so the demo
 *            studios show no real person
 *   library  a photograph the studio uploaded, named by its public name: 32
 *            random characters, never its id
 */
import { z } from 'zod';

/** Where the demo pictures are served from, on every host. */
export const DEMO_MEDIA_PATH = '/demo-media';

/** Each demo picture and its size in pixels. The sizes differ on purpose: a portfolio keeps each ratio. */
export const DEMO_MEDIA = {
  'dunes-wide': { width: 1920, height: 1080 },
  'shore-wide': { width: 1920, height: 1080 },
  'valley-wide': { width: 1920, height: 1080 },
  'coast-landscape': { width: 1500, height: 1000 },
  'meadow-landscape': { width: 1500, height: 1000 },
  'ridge-landscape': { width: 1500, height: 1000 },
  'harbour-landscape': { width: 1500, height: 1000 },
  'birch-portrait': { width: 1000, height: 1500 },
  'tide-portrait': { width: 1000, height: 1500 },
  'dusk-portrait': { width: 1000, height: 1500 },
  'field-tall': { width: 1200, height: 1500 },
  'lake-tall': { width: 1200, height: 1500 },
  'sun-square': { width: 1200, height: 1200 },
  'mist-square': { width: 1200, height: 1200 },
} as const satisfies Record<string, { width: number; height: number }>;

export type DemoMediaName = keyof typeof DEMO_MEDIA;
export const DEMO_MEDIA_NAMES = Object.keys(DEMO_MEDIA) as [DemoMediaName, ...DemoMediaName[]];

/** What a picture shows, for people who cannot see it. Required: a block has no decorative pictures. */
export const altSchema = z.string().trim().min(1, 'alt_missing').max(200, 'alt_too_long');

/** The name the public knows an uploaded file by. */
export const pictureRefSchema = z.string().regex(/^[a-f0-9]{32}$/, 'picture_ref_invalid');

export const imageSchema = z.discriminatedUnion('source', [
  z.strictObject({
    source: z.literal('demo'),
    name: z.enum(DEMO_MEDIA_NAMES),
    alt: altSchema,
  }),
  z.strictObject({
    source: z.literal('library'),
    ref: pictureRefSchema,
    alt: altSchema,
  }),
]);

export type Image = z.infer<typeof imageSchema>;

/**
 * The tiny blurred copy shown in a picture's place. It ends up in a style
 * attribute, so its shape is held tight: a base64 picture, no other character.
 */
export const blurSchema = z
  .string()
  .max(4000)
  .regex(/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/, 'blur_invalid');

export const PICTURE_FORMATS = ['avif', 'webp'] as const;
export type PictureFormat = (typeof PICTURE_FORMATS)[number];

/**
 * What a page is told about an uploaded picture so it can show it: its shape,
 * a tiny blurred stand-in, and where each size of it is. Public: it carries no
 * id, no file name and nothing of the original.
 */
export const pictureSchema = z.strictObject({
  /** In pixels, of the largest size. Its ratio is the picture's own. */
  width: z.int().min(1),
  height: z.int().min(1),
  /** A data URI of a few hundred bytes: an encoded picture and nothing else. */
  blur: blurSchema,
  variants: z
    .array(
      z.strictObject({
        format: z.enum(PICTURE_FORMATS),
        width: z.int().min(1),
        /** Below the address the public reads pictures from. */
        path: z.string().max(200),
      }),
    )
    .min(1),
});
export type Picture = z.infer<typeof pictureSchema>;

/** The uploaded pictures a page shows, by the name its blocks use for them. */
export const pictureMapSchema = z.record(pictureRefSchema, pictureSchema);
export type PictureMap = Readonly<Record<string, Picture>>;

/**
 * The one size of an uploaded picture that a search for pictures is pointed
 * to: the largest in the format every current browser and crawler reads. The
 * page offers this very address among its sizes, so the picture is found where
 * the site map says it is.
 */
export function largestVariant(picture: Picture): Picture['variants'][number] | undefined {
  const webp = picture.variants.filter((variant) => variant.format === 'webp');
  const candidates = webp.length > 0 ? webp : picture.variants;
  return candidates.reduce<Picture['variants'][number] | undefined>(
    (largest, variant) =>
      largest === undefined || variant.width > largest.width ? variant : largest,
    undefined,
  );
}

/**
 * Where the largest size of each photograph lies, below the address the public
 * reads pictures from. `refs` are the photographs a page shows; one the page
 * was not told about (removed, or not ready) is left out, as on the page.
 */
export function photographPaths(refs: readonly string[], pictures: PictureMap): string[] {
  return refs.flatMap((ref) => {
    const picture = pictures[ref];
    const largest = picture === undefined ? undefined : largestVariant(picture);
    return largest === undefined ? [] : [largest.path];
  });
}

/** What a renderer is given besides the blocks, to turn a reference into a picture. */
export interface MediaContext {
  pictures: PictureMap;
  /** The address the public reads uploaded pictures from, without a trailing slash. */
  baseUrl: string;
}

export const NO_MEDIA: MediaContext = { pictures: {}, baseUrl: '' };

/** What a renderer needs to put a picture on a page without the layout jumping. */
export interface ResolvedImage {
  /** The address of a size every browser can show. */
  src: string;
  width: number;
  height: number;
  alt: string;
  /** Better formats first. A browser takes the first it understands and the size it needs. */
  sources: { type: string; srcset: string }[];
  /** Shown in the picture's place until it arrives. */
  blur?: string;
}

/** The size offered to a browser that reads neither of the lists: wide enough for a phone and a column. */
const FALLBACK_WIDTH = 960;

/**
 * Where a picture is and what shape it has. A library picture that the page was
 * not told about (it was removed, or never became ready) resolves to nothing,
 * and the renderer leaves its place out.
 */
export function resolveImage(image: Image, media: MediaContext): ResolvedImage | undefined {
  if (image.source === 'demo') {
    const { width, height } = DEMO_MEDIA[image.name];
    return {
      src: `${DEMO_MEDIA_PATH}/${image.name}.svg`,
      width,
      height,
      alt: image.alt,
      sources: [],
    };
  }

  const picture = media.pictures[image.ref];
  if (picture === undefined) return undefined;
  const address = (path: string): string => `${media.baseUrl}/${path}`;
  const sized = (format: PictureFormat): Picture['variants'] =>
    picture.variants
      .filter((variant) => variant.format === format)
      .sort((a, b) => a.width - b.width);

  const sources = PICTURE_FORMATS.flatMap((format) => {
    const variants = sized(format);
    if (variants.length === 0) return [];
    return [
      {
        type: `image/${format}`,
        srcset: variants.map((variant) => `${address(variant.path)} ${variant.width}w`).join(', '),
      },
    ];
  });
  // WebP is the format every current browser shows. If a picture somehow has none, any size will do.
  const webp = sized('webp');
  const fallback =
    webp.findLast((variant) => variant.width <= FALLBACK_WIDTH) ?? webp[0] ?? picture.variants[0];
  if (fallback === undefined) return undefined;

  return {
    src: address(fallback.path),
    width: picture.width,
    height: picture.height,
    alt: image.alt,
    sources,
    blur: picture.blur,
  };
}
