import type { BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { ActionLink } from '../parts/action.tsx';
import { loadFor, Picture } from '../parts/picture.tsx';
import { RichTextBody } from '../parts/rich-text.tsx';
import { Section } from '../parts/section.tsx';
import type { BlockContext } from './context.ts';

/** Free-standing text at a comfortable reading width. */
export function RichTextBlock({ block }: { block: BlockOf<'rich-text'> }): ReactNode {
  return (
    <Section id={block.id} type="rich-text">
      <div className="mx-auto max-w-2xl editorial:mx-0 editorial:max-w-3xl">
        <RichTextBody document={block.body} />
      </div>
    </Section>
  );
}

/** A photograph beside a few paragraphs. On a narrow screen the photograph comes second. */
export function ImageText({
  block,
  context,
}: {
  block: BlockOf<'image-text'>;
  context: BlockContext;
}): ReactNode {
  return (
    <Section id={block.id} type="image-text">
      <div className="grid items-center gap-10 md:grid-cols-2 md:gap-14">
        <div className={block.imageSide === 'start' ? 'md:order-last' : ''}>
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">{block.heading}</h2>
          <div className="mt-5">
            <RichTextBody document={block.body} />
          </div>
          {block.action !== undefined && (
            <div className="mt-7">
              <ActionLink action={block.action} variant="secondary" />
            </div>
          )}
        </div>
        {/* A tall portrait is trimmed a little, so the block never grows far taller than its text. */}
        <Picture
          image={block.image}
          media={context.media}
          sizes="(min-width: 48rem) 50vw, 100vw"
          load={loadFor(context.opensPage)}
          className="max-h-[34rem] w-full rounded-site object-cover editorial:rounded-none"
        />
      </div>
    </Section>
  );
}
