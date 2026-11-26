/**
 * Putting a page in front of the public and taking it away again. Both change
 * what every visitor sees, so neither runs on its own: each is stored as a
 * proposal, and a person approves exactly this page and this version.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { readPageBlocks } from '../domain/document.ts';
import { pageLineDto } from './dto.ts';
import { pageLine } from './pages.ts';
import { assertPicturesReady } from './pictures.ts';

interface Target {
  page: queries.site.Page;
  version: queries.site.PageVersion;
  /** The number of the version that is live now, if any. */
  liveVersion: number | undefined;
}

/** Refuses a publication that could not work, before anyone is asked to approve it. */
export async function publishable(tx: StudioTx, pageId: string, number: number): Promise<Target> {
  const page = await queries.site.findPage(tx, pageId);
  if (page === undefined) throw new CommandError('not_found', 'page');
  const version = await queries.site.findPageVersion(tx, pageId, number);
  if (version === undefined) throw new CommandError('not_found', 'version');
  if (page.publishedVersionId === version.id) throw new CommandError('conflict', 'already_live');
  // An empty page would put a bare header and footer on the studio's site.
  if (!Array.isArray(version.blocks) || version.blocks.length === 0) {
    throw new CommandError('conflict', 'empty_page');
  }
  // An older version may show a photograph that has left the library since.
  await assertPicturesReady(tx, readPageBlocks(version));
  const live =
    page.publishedVersionId === null
      ? undefined
      : await queries.site.findPageVersionById(tx, page.publishedVersionId);
  return { page, version, liveVersion: live?.version };
}

export const address = async (tx: StudioTx, path: string): Promise<string> =>
  `${(await queries.site.findPrimaryHost(tx)) ?? ''}${path}`;

/** Makes `version` the one the public sees. Both a publication now and a scheduled one end here. */
export async function goLive(
  tx: StudioTx,
  page: queries.site.Page,
  version: queries.site.PageVersion,
  now: Date,
): Promise<void> {
  await queries.site.setPublishedVersion(tx, page.id, version.id, now);
  // The page answers at this address now. A redirect from it would be a second answer.
  await queries.redirects.deleteRedirectFrom(tx, page.path);
  // A schedule for this very version has nothing left to do. A schedule for another version
  // stays: a fix published today does not cancel what was planned for Friday.
  const waiting = await queries.pageSchedules.findScheduleOfPage(tx, page.id);
  if (waiting?.versionId === version.id) {
    await queries.pageSchedules.deletePageSchedule(tx, waiting.id);
  }
}

export const pagePublish = defineCommand({
  name: 'page.publish',
  summary: 'Make one version of a page the one the public sees.',
  input: z.strictObject({ pageId: z.uuid(), version: z.int().min(1) }),
  output: pageLineDto,
  permission: 'site:publish',
  effect: 'publish',
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  async preview(ctx, input) {
    const { page, version, liveVersion } = await publishable(ctx.tx, input.pageId, input.version);
    const redirect = await queries.redirects.findRedirectFrom(ctx.tx, page.path);
    return {
      facts: [
        { key: 'page', value: version.title },
        { key: 'address', value: await address(ctx.tx, page.path) },
        { key: 'version', value: String(version.version) },
        { key: 'replaces', value: liveVersion === undefined ? '' : String(liveVersion) },
        // Where this address leads today, if it is a redirect. The page takes its place.
        { key: 'endsRedirect', value: redirect?.toPath ?? '' },
      ],
    };
  },
  async handler(ctx, input) {
    // Checked again: the page may have changed between the preview and the approval.
    const { page, version } = await publishable(ctx.tx, input.pageId, input.version);
    await goLive(ctx.tx, page, version, ctx.now);
    ctx.entity('page', page.id);
    return pageLine(ctx.tx, page.id);
  },
});

async function live(tx: StudioTx, pageId: string): Promise<Omit<Target, 'liveVersion'>> {
  const page = await queries.site.findPage(tx, pageId);
  if (page === undefined) throw new CommandError('not_found', 'page');
  if (page.publishedVersionId === null) throw new CommandError('conflict', 'not_live');
  const version = await queries.site.findPageVersionById(tx, page.publishedVersionId);
  if (version === undefined) throw new CommandError('not_found', 'version');
  return { page, version };
}

export const pageUnpublish = defineCommand({
  name: 'page.unpublish',
  summary: 'Take a page off the public site. Its versions are kept.',
  input: z.strictObject({ pageId: z.uuid() }),
  output: pageLineDto,
  permission: 'site:publish',
  effect: 'publish',
  async preview(ctx, input) {
    const { page, version } = await live(ctx.tx, input.pageId);
    const leading = await queries.redirects.listRedirectsTo(ctx.tx, page.path);
    return {
      facts: [
        { key: 'page', value: version.title },
        { key: 'address', value: await address(ctx.tx, page.path) },
        { key: 'version', value: String(version.version) },
        // How many other addresses lead here. Each would end at "not found" too.
        { key: 'redirects', value: String(leading.length) },
      ],
    };
  },
  async handler(ctx, input) {
    const { page } = await live(ctx.tx, input.pageId);
    await queries.site.setPublishedVersion(ctx.tx, page.id, null, ctx.now);
    ctx.entity('page', page.id);
    return pageLine(ctx.tx, page.id);
  },
});
