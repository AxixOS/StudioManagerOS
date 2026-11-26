/**
 * What one version of a page holds: its title, the texts for search engines
 * and its blocks. Pure rules only; the commands store and read it.
 */
import { z } from 'zod';
import { blockSchema, type Block } from './blocks.ts';

/**
 * The edition of the block vocabulary a version was written in. Stored with
 * every version, so a later change to a block's shape can tell old content
 * from new instead of guessing.
 */
export const PAGE_SCHEMA_VERSION = 1;

export const MAX_BLOCKS = 40;

/**
 * What a page is for. All three are lists of the same blocks, drawn by the same
 * renderer:
 *
 *   page     a page of the site, which can stand in its menu
 *   landing  a page somebody arrives at from an advertisement or a link. It
 *            stands in no menu and shows none, so the one thing it asks for
 *            is the only way on
 *   post     an entry of the blog, with the day it first went public
 */
export const PAGE_KINDS = ['page', 'landing', 'post'] as const;
export type PageKind = (typeof PAGE_KINDS)[number];
export const pageKindSchema = z.enum(PAGE_KINDS);

export const pageTitleSchema = z.string().trim().min(1, 'title_missing').max(80, 'title_too_long');

export const pageDocumentSchema = z
  .strictObject({
    /** The page's name: in the menu, in the browser tab, and as the heading when no hero gives one. */
    title: pageTitleSchema,
    /** Replaces the title in search results when the studio wants different words there. */
    seoTitle: z.string().trim().min(1).max(70).nullable(),
    seoDescription: z.string().trim().min(1).max(200).nullable(),
    blocks: z.array(blockSchema).max(MAX_BLOCKS, 'too_many_blocks'),
  })
  .superRefine((document, context) => {
    const seen = new Set<string>();
    document.blocks.forEach((block, index) => {
      if (seen.has(block.id)) {
        context.addIssue({
          code: 'custom',
          message: 'block_id_repeated',
          path: ['blocks', index, 'id'],
        });
      }
      seen.add(block.id);
      // A hero carries the page's top heading, so it opens the page or is not there at all.
      if (block.type === 'hero' && index > 0) {
        context.addIssue({
          code: 'custom',
          message: 'hero_not_first',
          path: ['blocks', index, 'type'],
        });
      }
    });
  });

export type PageDocument = z.infer<typeof pageDocumentSchema>;

/** A stored version read back. Content written in an edition this code does not know is refused, not guessed at. */
export function readPageBlocks(stored: { schemaVersion: number; blocks: unknown }): Block[] {
  if (stored.schemaVersion !== PAGE_SCHEMA_VERSION) {
    throw new Error(`Page content of edition ${stored.schemaVersion} cannot be read.`);
  }
  return z.array(blockSchema).parse(stored.blocks);
}

/** The calendar day at `now` in a time zone, as `YYYY-MM-DD`. */
export function localDate(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string): string => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Whether a block is shown on `today`. Only a seasonal call to action can be out of season. */
export function isInSeason(block: Block, today: string): boolean {
  if (block.type !== 'cta') return true;
  if (block.showFrom !== undefined && today < block.showFrom) return false;
  if (block.showUntil !== undefined && today > block.showUntil) return false;
  return true;
}
