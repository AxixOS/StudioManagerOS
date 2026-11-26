/**
 * What a visitor is told about the day a page went public, through the commands
 * and against Postgres. A blog post shows it; it is the studio's day, not UTC's.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { sampleBlocks } from '../src/testing/index.ts';
import { createPage, createSiteHarness, publish, view, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('site-posts');
});

afterAll(async () => {
  await site.close();
});

/** Publishes as a person does, with the clock at `instant`. */
async function publishAt(pageId: string, instant: string, version = 1): Promise<void> {
  const kernel = site.kernelAt(new Date(instant));
  const proposed = await kernel.run(commands.page.publish, { pageId, version }, site.owner);
  if (proposed.status !== 'proposed') throw new Error('page.publish must be proposed.');
  await kernel.approve(proposed.proposal.id, site.owner);
}

async function createPost(path: string, title: string): Promise<string> {
  const result = await site.kernel.run(
    commands.page.create,
    {
      locale: 'de',
      kind: 'post',
      path,
      navOrder: null,
      document: {
        title,
        seoTitle: null,
        seoDescription: null,
        blocks: [sampleBlocks['rich-text']],
      },
    },
    site.owner,
  );
  if (result.status !== 'done') throw new Error('page.create did not run.');
  return result.output.id;
}

describe('the day a page went public', () => {
  it('is the studio’s day: half past eleven in London is already tomorrow in Vienna', async () => {
    const late = await createPost('/blog/spaet', 'Spät');
    await publishAt(late, '2026-11-14T23:30:00Z');
    const { page } = await view(site, '/blog/spaet');
    expect(page.kind).toBe('post');
    expect(page.published).toBe('2026-11-15');
  });

  it('stays the first day, whatever is published later', async () => {
    const post = await createPost('/blog/erster-tag', 'Erster Tag');
    await publishAt(post, '2026-11-10T09:00:00Z');
    await site.kernel.run(
      commands.page.saveDraft,
      {
        pageId: post,
        baseVersion: 1,
        document: {
          title: 'Erster Tag, neu',
          seoTitle: null,
          seoDescription: null,
          blocks: [sampleBlocks['rich-text']],
        },
      },
      site.owner,
    );
    await publishAt(post, '2026-11-16T09:00:00Z', 2);
    const { page } = await view(site, '/blog/erster-tag');
    expect(page.title).toBe('Erster Tag, neu');
    expect(page.published).toBe('2026-11-10');
    // The moment it last changed is the newer one.
    expect(page.updatedAt.startsWith('2026-11-16')).toBe(true);
  });

  it('is known for every live page, and unknown for one that never was public', async () => {
    const plain = await createPage(site, { path: '/kontakt', title: 'Kontakt' });
    await publish(site, plain);
    expect((await view(site, '/kontakt')).page.published).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // A preview of a page that was never public has no day to show.
    const draft = await createPost('/blog/entwurf', 'Entwurf');
    const preview = await site.kernel.run(
      commands.page.previewDraft,
      { pageId: draft },
      site.owner,
    );
    if (preview.status !== 'done') throw new Error('page.preview-draft did not run.');
    expect(preview.output.view.page?.published).toBeNull();
  });
});
