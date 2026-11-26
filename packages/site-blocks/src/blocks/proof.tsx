import type { BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { Section, SectionHeading } from '../parts/section.tsx';
import { Stars } from '../parts/stars.tsx';
import type { BlockContext } from './context.ts';

interface ReviewsProps {
  block: BlockOf<'reviews'>;
  context: BlockContext;
}

/**
 * What clients said. Each review says who wrote it and where it came from.
 * Stars appear only when the review has a rating: a missing rating is never
 * drawn as five.
 */
export function Reviews({ block, context }: ReviewsProps): ReactNode {
  const { t } = context;
  return (
    <Section id={block.id} type="reviews" tone="band">
      <SectionHeading heading={block.heading} />
      <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {block.items.map((review) => (
          <li key={`${review.author}:${review.quote.slice(0, 24)}`}>
            <figure className="flex h-full flex-col rounded-site border border-line bg-card p-6 editorial:rounded-none editorial:border-0 editorial:border-t editorial:bg-transparent editorial:px-0">
              {review.rating !== undefined && (
                <Stars
                  rating={review.rating}
                  label={t('reviews.rating', { rating: review.rating })}
                />
              )}
              <blockquote className="mt-3 grow text-ink">
                <p>{review.quote}</p>
              </blockquote>
              <figcaption className="mt-5 text-base">
                <span className="font-semibold text-heading">{review.author}</span>
                {review.context !== undefined && (
                  <span className="block text-muted">{review.context}</span>
                )}
                <span className="block text-sm text-muted">
                  {t(review.source === 'google' ? 'reviews.google' : 'reviews.direct')}
                </span>
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** A few figures the studio states about itself. Each is a pair: the figure, and what it counts. */
export function TrustFacts({ block }: { block: BlockOf<'trust-facts'> }): ReactNode {
  return (
    <Section id={block.id} type="trust-facts" tone="band">
      <SectionHeading heading={block.heading} />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-10 text-center lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none editorial:text-left">
        {block.items.map((fact) => (
          // Read as "label: value"; shown with the figure on top.
          <div key={fact.label} className="flex flex-col-reverse">
            <dt className="mt-2 text-base text-muted">{fact.label}</dt>
            <dd className="font-heading text-4xl font-semibold tracking-tight text-heading sm:text-5xl">
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
