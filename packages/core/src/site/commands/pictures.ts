/**
 * The pictures a page takes from the studio's library. A block names a picture
 * by its public name; these two functions are the only places that turn that
 * name into something a page can show, and both look inside the studio only.
 */
import { queries, type StudioTx } from '@studio/db';
import { CommandError } from '../../kernel/index.ts';
import { pictureOf } from '../../media/domain/assets.ts';
import { libraryRefsOf, type Block } from '../domain/blocks.ts';
import type { Picture } from '../domain/media.ts';

/**
 * What a renderer needs for every library picture in `blocks`. A picture that
 * was removed, or that the pipeline has not finished, is simply not in the
 * answer, and the renderer leaves its place out.
 */
export async function picturesFor(
  tx: StudioTx,
  blocks: readonly Block[],
): Promise<Record<string, Picture>> {
  const pictures: Record<string, Picture> = {};
  for (const asset of await queries.media.findAssetsByPublicId(tx, libraryRefsOf(blocks))) {
    if (asset.status !== 'ready') continue;
    const picture = pictureOf(asset);
    if (picture !== undefined) pictures[asset.publicId] = picture;
  }
  return pictures;
}

/**
 * Refuses content that shows a picture the library cannot show: one that does
 * not exist here (another studio's public name counts as that), was removed,
 * or is not ready. So a page is never saved or published with a hole in it.
 */
export async function assertPicturesReady(tx: StudioTx, blocks: readonly Block[]): Promise<void> {
  const refs = libraryRefsOf(blocks);
  if (refs.length === 0) return;
  const pictures = await picturesFor(tx, blocks);
  if (refs.some((ref) => pictures[ref] === undefined)) {
    throw new CommandError('conflict', 'unknown_picture');
  }
}
