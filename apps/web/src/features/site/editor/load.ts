/**
 * What the page editor reads on the server, for somebody who is signed in and
 * works for the studio. Nothing here answers a visitor.
 */
import { commands, type AssetDto, type SitePageDto } from '@studio/core';
import { isCommandError, type UserActor } from '@studio/core/kernel';
import type { DraftIssue } from '@studio/core/site';
import { cache } from 'react';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

/** The library is read a page at a time. This many pages are plenty for one site's pictures. */
const MOST_PAGES = 25;

/** Every photograph of the library that a page can show: ready, and described in words. */
export async function usablePictures(actor: UserActor): Promise<AssetDto[]> {
  const found: AssetDto[] = [];
  let before: string | undefined;
  for (let page = 0; page < MOST_PAGES; page += 1) {
    const result = await getKernel().run(
      commands.asset.list,
      before === undefined ? {} : { before },
      actor,
    );
    if (result.status !== 'done') break;
    found.push(
      ...result.output.assets.filter((asset) => asset.picture !== null && asset.alt !== null),
    );
    if (result.output.next === null) break;
    before = result.output.next;
  }
  return found;
}

export interface DraftPreview {
  /** The working copy as the one renderer takes it, or the newest version while something is missing. */
  view: SitePageDto;
  /** What is missing in the working copy. */
  issues: DraftIssue[];
}

/**
 * A page's working copy as it would look on the site. `undefined` for a page
 * that does not exist or that this person may not edit: the same answer for
 * both, so an address reveals nothing. Read once per request.
 */
export const loadDraftPreview = cache(
  async (slug: string, pageId: string): Promise<DraftPreview | undefined> => {
    const { actor } = await requireMember(slug);
    try {
      const result = await getKernel().run(commands.page.previewDraft, { pageId }, actor);
      return result.status === 'done' ? result.output : undefined;
    } catch (error) {
      if (isCommandError(error)) return undefined;
      throw error;
    }
  },
);
