import { resolveImage, type Image, type MediaContext } from '@studio/core/site';
import type { CSSProperties, ReactNode } from 'react';

/**
 * When a picture is fetched:
 *   priority  first of all: the one picture a visitor sees first on the page
 *   eager     with the page: other pictures that are on screen straight away
 *   lazy      when the reader comes near it: everything further down
 */
export type PictureLoad = 'priority' | 'eager' | 'lazy';

/**
 * How the pictures of a block load. The block that opens a page is on screen at
 * once, so its first picture has priority and the next two come with the page;
 * a picture that waited to be scrolled to would be the last thing to appear at
 * the top of the page. Everything else waits until the reader comes near.
 */
export function loadFor(opensPage: boolean, index = 0): PictureLoad {
  if (!opensPage) return 'lazy';
  if (index === 0) return 'priority';
  return index < 3 ? 'eager' : 'lazy';
}

interface PictureProps {
  image: Image;
  /** The uploaded pictures of the page, and where they are read from. */
  media: MediaContext;
  className?: string;
  load?: PictureLoad;
  /**
   * How wide the picture is drawn at which screen width, in the browser's own
   * notation. The browser uses it to pick the smallest size that is sharp.
   */
  sizes?: string;
}

/**
 * A picture at its own aspect ratio. Width and height are always written into
 * the page, so the browser reserves the space and nothing jumps when the
 * picture arrives.
 *
 * A photograph the studio uploaded is offered in two formats and several
 * sizes, and a tiny blurred copy of it fills its place until it is there. A
 * picture the page was not told about is left out.
 */
export function Picture({
  image,
  media,
  className,
  load = 'lazy',
  sizes = '100vw',
}: PictureProps): ReactNode {
  const resolved = resolveImage(image, media);
  if (resolved === undefined) return null;
  const { src, width, height, alt, sources, blur } = resolved;

  const standIn: CSSProperties | undefined =
    blur === undefined
      ? undefined
      : {
          backgroundImage: `url("${blur}")`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        };
  const picture = (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      className={className}
      style={standIn}
      loading={load === 'lazy' ? 'lazy' : 'eager'}
      decoding={load === 'priority' ? 'sync' : 'async'}
      fetchPriority={load === 'priority' ? 'high' : 'auto'}
    />
  );
  if (sources.length === 0) return picture;

  // `contents`: the wrapper makes no box of its own, so the picture is laid out exactly as before.
  // Its sources must make none either: with the wrapper gone, a grid gives each empty
  // `<source>` a cell of its own and pushes the picture out of its place.
  return (
    <picture className="contents">
      {sources.map((source) => (
        <source
          key={source.type}
          type={source.type}
          srcSet={source.srcset}
          sizes={sizes}
          className="hidden"
        />
      ))}
      {picture}
    </picture>
  );
}
