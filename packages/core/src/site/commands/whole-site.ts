/**
 * Two things done to a site as a whole: publishing everything that is waiting,
 * and handing out a link to look at the drafts first.
 *
 * `site.publish` is how a draft that onboarding wrote goes live: one approved
 * step for all its pages, instead of one confirmation per page. It changes what
 * the public sees, so it is a proposal like `page.publish`.
 *
 * A preview link lets somebody without an account see the newest versions on
 * the studio's own host. Only the hash of its secret is kept, it ends after a
 * week, and making a new one ends the old one.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { readPageBlocks } from '../domain/document.ts';
import { lookOrDefault } from '../domain/look.ts';
import { assertPicturesReady } from './pictures.ts';

export const PREVIEW_DAYS = 7;

const hashOf = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Whether `token` is the secret of the site's current preview link, and the link has not ended. */
export async function previewIsOpen(tx: StudioTx, token: string, now: Date): Promise<boolean> {
  const settings = await queries.site.findSiteSettings(tx);
  if (settings?.previewTokenHash == null || settings.previewExpiresAt == null) return false;
  if (settings.previewExpiresAt.getTime() <= now.getTime()) return false;
  const given = Buffer.from(hashOf(token), 'hex');
  const kept = Buffer.from(settings.previewTokenHash, 'hex');
  return given.length === kept.length && timingSafeEqual(given, kept);
}

interface Waiting {
  pageId: string;
  path: string;
  title: string;
  versionId: string;
  blocks: ReturnType<typeof readPageBlocks>;
}

/** Every page whose newest version is not the one the public sees. */
async function waiting(tx: StudioTx): Promise<Waiting[]> {
  const found: Waiting[] = [];
  for (const { page, latest, publishedVersion } of await queries.site.listPages(tx)) {
    if (latest.version === publishedVersion) continue;
    const version = await queries.site.findPageVersion(tx, page.id, latest.version);
    if (version === undefined) continue;
    found.push({
      pageId: page.id,
      path: page.path,
      title: version.title,
      versionId: version.id,
      blocks: readPageBlocks(version),
    });
  }
  return found;
}

export const sitePublish = defineCommand({
  name: 'site.publish',
  summary: 'Make the newest version of every page live: the whole site as it is drafted now.',
  input: z.strictObject({}),
  output: z.strictObject({
    published: z.array(z.strictObject({ path: z.string(), title: z.string() })),
  }),
  permission: 'site:publish',
  effect: 'publish',
  async preview(ctx) {
    const pages = await waiting(ctx.tx);
    if (pages.length === 0) throw new CommandError('conflict', 'nothing_to_publish');
    return {
      facts: [
        { key: 'host', value: (await queries.site.findPrimaryHost(ctx.tx)) ?? '' },
        { key: 'pages', value: String(pages.length) },
        { key: 'addresses', value: pages.map((page) => page.path).join(', ') },
      ],
    };
  },
  async handler(ctx) {
    // Read again: a page may have been saved or published between the preview and the approval.
    const pages = await waiting(ctx.tx);
    if (pages.length === 0) throw new CommandError('conflict', 'nothing_to_publish');
    for (const page of pages) {
      await assertPicturesReady(ctx.tx, page.blocks);
      await queries.site.setPublishedVersion(ctx.tx, page.pageId, page.versionId, ctx.now);
      // The page answers at this address now. A redirect from it would be a second answer.
      await queries.redirects.deleteRedirectFrom(ctx.tx, page.path);
    }
    ctx.entity('site', ctx.studioId);
    return { published: pages.map(({ path, title }) => ({ path, title })) };
  },
});

export const sitePreviewLink = defineCommand({
  name: 'site.preview-link',
  summary: 'Make a link that shows the site’s drafts for a week. It replaces the link before it.',
  input: z.strictObject({}),
  output: z.strictObject({
    host: z.string(),
    /** The secret part of the link. Shown once; only its hash is kept. */
    token: z.string(),
    expiresAt: z.iso.datetime(),
  }),
  permission: 'site:edit',
  effect: 'write',
  async handler(ctx) {
    const host = await queries.site.findPrimaryHost(ctx.tx);
    if (host === undefined) throw new CommandError('not_found', 'site');
    const token = randomBytes(24).toString('base64url');
    const expiresAt = new Date(ctx.now.getTime() + PREVIEW_DAYS * 24 * 60 * 60 * 1000);
    await queries.site.savePreview(ctx.tx, {
      studioId: ctx.studioId,
      preview: { tokenHash: hashOf(token), expiresAt },
      look: lookOrDefault(await queries.site.findSiteSettings(ctx.tx)),
      now: ctx.now,
    });
    ctx.entity('site', ctx.studioId);
    return { host, token, expiresAt: expiresAt.toISOString() };
  },
});
