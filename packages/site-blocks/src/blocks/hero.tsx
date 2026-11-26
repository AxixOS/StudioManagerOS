import type { BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { ActionLink } from '../parts/action.tsx';
import { Picture } from '../parts/picture.tsx';
import { CONTAINER } from '../parts/section.tsx';
import type { BlockContext } from './context.ts';

/**
 * The opening of a page, with the page's one top-level heading.
 *
 * Classic: words on the left, the photograph framed on the right.
 * Editorial: the photograph runs edge to edge and the words sit below it,
 * large, on the plain ground. Words are never set on top of a photograph, so
 * they stay readable whatever the picture is.
 */
export function Hero({
  block,
  context,
}: {
  block: BlockOf<'hero'>;
  context: BlockContext;
}): ReactNode {
  const hasImage = block.image !== undefined;
  return (
    <section id={block.id} data-block="hero" className="bg-ground">
      <div
        className={
          hasImage
            ? `${CONTAINER} grid gap-10 py-12 sm:py-16 lg:grid-cols-2 lg:items-center lg:py-20 editorial:max-w-none editorial:grid-cols-1 editorial:gap-0 editorial:p-0 sm:editorial:p-0 lg:editorial:grid-cols-1 lg:editorial:p-0`
            : `${CONTAINER} py-16 text-center sm:py-24 editorial:text-left`
        }
      >
        <div
          className={
            hasImage
              ? 'editorial:mx-auto editorial:w-full editorial:max-w-6xl editorial:px-5 editorial:py-12 sm:editorial:px-8 lg:editorial:py-20'
              : 'mx-auto max-w-3xl editorial:mx-0 editorial:max-w-4xl'
          }
        >
          {block.eyebrow !== undefined && (
            <p className="mb-4 text-sm font-semibold tracking-widest text-muted uppercase">
              {block.eyebrow}
            </p>
          )}
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl editorial:max-w-4xl editorial:text-5xl sm:editorial:text-6xl lg:editorial:text-7xl">
            {block.heading}
          </h1>
          {block.text !== undefined && (
            <p className="mt-6 max-w-xl text-lg text-ink sm:text-xl editorial:max-w-2xl">
              {block.text}
            </p>
          )}
          {block.actions.length > 0 && (
            <div
              className={`mt-8 flex flex-wrap gap-3 ${hasImage ? '' : 'justify-center editorial:justify-start'}`}
            >
              {block.actions.map((action, index) => (
                <ActionLink
                  key={action.href}
                  action={action}
                  variant={index === 0 ? 'primary' : 'secondary'}
                />
              ))}
            </div>
          )}
        </div>
        {block.image !== undefined && (
          <div className="editorial:order-first">
            {/*
              The picture's shape is always stated here (4:3, or 16:9 edge to edge), never
              reset to "automatic": that would throw away the place the browser keeps free
              for it, and the heading would jump when the picture arrives.
            */}
            <Picture
              image={block.image}
              media={context.media}
              load="priority"
              className="aspect-[4/3] w-full rounded-site object-cover editorial:aspect-[16/9] editorial:max-h-[70vh] editorial:rounded-none"
            />
          </div>
        )}
      </div>
    </section>
  );
}
