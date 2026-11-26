import type { BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { loadFor, Picture } from '../parts/picture.tsx';
import { Section, SectionHeading } from '../parts/section.tsx';
import type { BlockContext } from './context.ts';

interface Props {
  block: BlockOf<'services'>;
  context: BlockContext;
}

/**
 * What the studio offers, as a grid. When a service has a page of its own, its
 * title is the link and the whole card can be clicked; the link is still one
 * element with one name, so a screen reader hears each service once.
 */
export function Services({ block, context }: Props): ReactNode {
  return (
    <Section id={block.id} type="services">
      <SectionHeading heading={block.heading} intro={block.intro} />
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 editorial:gap-x-8 editorial:gap-y-12 lg:editorial:grid-cols-2">
        {block.items.map((item, index) => (
          <li
            key={item.title}
            className="relative overflow-hidden rounded-site border border-line bg-card editorial:overflow-visible editorial:rounded-none editorial:border-0 editorial:bg-transparent"
          >
            {item.image !== undefined && (
              <Picture
                image={item.image}
                media={context.media}
                sizes="(min-width: 64rem) 33vw, (min-width: 40rem) 50vw, 100vw"
                load={loadFor(context.opensPage, index)}
                className="aspect-[4/3] w-full object-cover editorial:aspect-[3/2]"
              />
            )}
            <div className="p-6 editorial:px-0 editorial:pt-5 editorial:pb-0">
              <h3 className="text-xl font-semibold">
                {item.href === undefined ? (
                  item.title
                ) : (
                  <a
                    href={item.href}
                    className="no-underline after:absolute after:inset-0 hover:text-brand"
                  >
                    {item.title}
                  </a>
                )}
              </h3>
              {item.text !== undefined && <p className="mt-2 text-muted">{item.text}</p>}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
