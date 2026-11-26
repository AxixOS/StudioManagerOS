import type { BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { formatDay } from '../chrome/day.ts';
import { Section, SectionHeading } from '../parts/section.tsx';
import type { BlockContext } from './context.ts';

interface Props {
  block: BlockOf<'posts'>;
  context: BlockContext;
}

/**
 * The site's newest blog posts: each one's title as a link, the day it went
 * public and, where the studio wrote one, its description. Nothing else is
 * said about a post: no words are made up for it.
 */
export function Posts({ block, context }: Props): ReactNode {
  const { t, locale } = context;
  const posts = context.posts.slice(0, block.limit);
  return (
    <Section id={block.id} type="posts">
      <SectionHeading heading={block.heading} />
      {posts.length === 0 ? (
        <p className="text-center text-lg text-muted editorial:text-left">{t('posts.none')}</p>
      ) : (
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {posts.map((post) => (
            <li key={post.path}>
              <article className="flex h-full flex-col rounded-site border border-line bg-card p-6 editorial:rounded-none editorial:border-0 editorial:border-t editorial:bg-transparent editorial:px-0">
                <h3 className="text-xl font-semibold tracking-tight">
                  <a href={post.path} className="text-heading hover:text-brand">
                    {post.title}
                  </a>
                </h3>
                {post.published !== null && (
                  <p className="mt-2 text-base text-muted">
                    <time dateTime={post.published}>{formatDay(post.published, locale)}</time>
                  </p>
                )}
                {post.description !== null && <p className="mt-3 text-ink">{post.description}</p>}
              </article>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
