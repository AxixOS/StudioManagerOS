import { describe, expect, it } from 'vitest';
import { postsFor, type PostCandidate } from './posts.ts';

const page = (
  path: string,
  firstPublishedAt: string | null,
  overrides: Partial<PostCandidate> = {},
): PostCandidate => ({
  kind: 'post',
  locale: 'de',
  path,
  title: `Title of ${path}`,
  seoDescription: null,
  firstPublishedAt: firstPublishedAt === null ? null : new Date(firstPublishedAt),
  ...overrides,
});

const options = { locale: 'de', limit: 3, except: '/blog', timeZone: 'Europe/Vienna' };

describe('a list of posts', () => {
  it('shows the newest posts first, as many as it asks for', () => {
    const pages = [
      page('/blog/a', '2026-11-01T10:00:00Z'),
      page('/blog/b', '2026-11-03T10:00:00Z'),
      page('/blog/c', '2026-11-02T10:00:00Z'),
      page('/blog/d', '2026-10-30T10:00:00Z'),
    ];
    expect(postsFor(pages, options).map((post) => post.path)).toEqual([
      '/blog/b',
      '/blog/c',
      '/blog/a',
    ]);
  });

  it('shows posts only: no page, no landing page, not the page it is on', () => {
    const pages = [
      page('/blog', '2026-11-05T10:00:00Z', { kind: 'page' }),
      page('/herbst', '2026-11-04T10:00:00Z', { kind: 'landing' }),
      page('/blog', '2026-11-05T10:00:00Z'),
      page('/blog/a', '2026-11-01T10:00:00Z'),
    ];
    expect(postsFor(pages, options).map((post) => post.path)).toEqual(['/blog/a']);
  });

  it('shows the posts of its own language only', () => {
    const pages = [
      page('/blog/a', '2026-11-01T10:00:00Z'),
      page('/en/blog/a', '2026-11-02T10:00:00Z', { locale: 'en' }),
    ];
    expect(postsFor(pages, options).map((post) => post.path)).toEqual(['/blog/a']);
  });

  it('says each post’s day in the studio’s time zone, and its description where it has one', () => {
    const [post] = postsFor(
      [page('/blog/a', '2026-11-14T23:30:00Z', { seoDescription: 'Über das Abendlicht.' })],
      options,
    );
    expect(post).toEqual({
      title: 'Title of /blog/a',
      path: '/blog/a',
      published: '2026-11-15',
      description: 'Über das Abendlicht.',
    });
  });

  it('in a preview, a post that was never public comes first and has no day', () => {
    const pages = [page('/blog/a', '2026-11-01T10:00:00Z'), page('/blog/neu', null)];
    expect(postsFor(pages, options)).toMatchObject([
      { path: '/blog/neu', published: null },
      { path: '/blog/a' },
    ]);
  });

  it('keeps a fixed order for posts of the same moment', () => {
    const pages = [
      page('/blog/b', '2026-11-01T10:00:00Z'),
      page('/blog/a', '2026-11-01T10:00:00Z'),
    ];
    expect(postsFor(pages, options).map((post) => post.path)).toEqual(['/blog/a', '/blog/b']);
  });
});
