import { resolveImage, type BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { galleryStyle, placementStyle } from '../parts/masonry.ts';
import { loadFor, Picture } from '../parts/picture.tsx';
import { CONTAINER, SectionHeading } from '../parts/section.tsx';
import type { BlockContext } from './context.ts';

interface Props {
  block: BlockOf<'portfolio'>;
  context: BlockContext;
}

/**
 * Photographs in columns, each at its own aspect ratio: a portrait stays a
 * portrait and nothing is cropped to fit a grid.
 *
 * Which column a photograph goes in is worked out here from its size (see
 * `masonry.ts`), so the first photographs in the list are the ones at the top,
 * and every photograph's place is kept free before it arrives. The stylesheet
 * draws it (`.site-gallery`); there is no script.
 */
export function Portfolio({ block, context }: Props): ReactNode {
  // A photograph the page was not told about (it has left the library) is left out,
  // and the others close up: a gallery never shows a hole.
  const shown = block.images.flatMap((image) => {
    const resolved = resolveImage(image, context.media);
    return resolved === undefined ? [] : [{ image, ratio: resolved.width / resolved.height }];
  });
  const places = placementStyle(shown.map((entry) => entry.ratio));
  return (
    <section
      id={block.id}
      data-block="portfolio"
      className="bg-ground py-14 sm:py-20 editorial:py-16 sm:editorial:py-28"
    >
      <div className={CONTAINER}>
        <SectionHeading heading={block.heading} intro={block.intro} />
      </div>
      {/* The editorial layout lets the photographs run from edge to edge. */}
      <div className={`${CONTAINER} editorial:max-w-none editorial:px-1 sm:editorial:px-1`}>
        <div className="site-gallery">
          <ul style={galleryStyle()}>
            {shown.map(({ image }, index) => (
              <li key={index} style={places[index]}>
                <Picture
                  image={image}
                  media={context.media}
                  sizes="(min-width: 44rem) 33vw, 50vw"
                  load={loadFor(context.opensPage, index)}
                  className="rounded-site editorial:rounded-none"
                />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
