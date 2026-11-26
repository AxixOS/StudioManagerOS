/**
 * Giving a page another address (ADR 0038).
 *
 * An address that was ever public never just disappears: when such a page
 * moves, its old address leads to the new one from then on, and every address
 * that led to the old one leads to the new one directly. The database holds the
 * first half of that itself: it refuses the move unless the redirect is there.
 *
 * Moving changes what a visitor is answered at two addresses, so it is a
 * proposal a person approves.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { pagePathSchema } from '../domain/path.ts';
import { pageLineDto } from './dto.ts';
import { pageLine } from './pages.ts';

interface Move {
  page: queries.site.Page;
  title: string;
  /** Whether the old address leads to the new one afterwards: only an address that was public needs to. */
  leavesRedirect: boolean;
  /** How many other addresses lead to the old one today. */
  followers: number;
}

async function movable(tx: StudioTx, pageId: string, path: string): Promise<Move> {
  const page = await queries.site.findPage(tx, pageId);
  if (page === undefined) throw new CommandError('not_found', 'page');
  if (page.path === path) throw new CommandError('conflict', 'same_address');
  if ((await queries.site.findPageByPath(tx, path)) !== undefined) {
    throw new CommandError('conflict', 'path_taken');
  }
  const latest = await queries.site.latestPageVersion(tx, page.id);
  return {
    page,
    title: latest?.title ?? '',
    leavesRedirect: page.firstPublishedAt !== null,
    followers: (await queries.redirects.listRedirectsTo(tx, page.path)).length,
  };
}

export const pageMove = defineCommand({
  name: 'page.move',
  summary:
    'Give a page another address. If it was ever public, the old address leads to the new one from then on.',
  input: z.strictObject({ pageId: z.uuid(), path: pagePathSchema }),
  output: pageLineDto,
  permission: 'site:publish',
  effect: 'publish',
  async preview(ctx, input) {
    const move = await movable(ctx.tx, input.pageId, input.path);
    const host = (await queries.site.findPrimaryHost(ctx.tx)) ?? '';
    return {
      facts: [
        { key: 'page', value: move.title },
        { key: 'from', value: `${host}${move.page.path}` },
        { key: 'to', value: `${host}${input.path}` },
        { key: 'redirect', value: move.leavesRedirect ? 'yes' : 'no' },
        { key: 'followers', value: String(move.followers) },
      ],
    };
  },
  async handler(ctx, input) {
    const { page, leavesRedirect } = await movable(ctx.tx, input.pageId, input.path);
    if (leavesRedirect) {
      // First the redirect, then the move: the database refuses them the other way round.
      await queries.redirects.putRedirect(ctx.tx, {
        studioId: ctx.studioId,
        fromPath: page.path,
        toPath: input.path,
        reason: 'moved',
        createdByType: ctx.actor.kind,
        createdById: actorId(ctx.actor),
      });
      // The page claims its new address. A redirect from there (the page may be moving
      // back to where it once was) would send visitors round in a circle.
      await queries.redirects.deleteRedirectFrom(ctx.tx, input.path);
    }
    // Whatever led to the old address leads to the new one directly: nobody is sent on twice.
    await queries.redirects.retargetRedirects(ctx.tx, page.path, input.path);
    await queries.site.movePage(ctx.tx, page.id, input.path, ctx.now);
    ctx.entity('page', page.id);
    return pageLine(ctx.tx, page.id);
  },
});
