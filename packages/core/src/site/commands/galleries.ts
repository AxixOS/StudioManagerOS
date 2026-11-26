/**
 * Getting photographs from the library onto a page: the quick way next to the
 * editor. Choose photographs, choose a gallery, done.
 *
 * Nothing here reaches the public. The photographs go where the page's newest
 * content is: into its working copy if somebody is editing it (ADR 0037), or
 * into a new draft version if nobody is. Publishing is the same approved step
 * as ever.
 */
import { isUniqueViolation, queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand, type CommandContext } from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { MAX_GALLERY_PICTURES } from '../domain/blocks.ts';
import { PAGE_SCHEMA_VERSION, pageDocumentSchema, readPageBlocks } from '../domain/document.ts';
import { draftDocumentSchema, type DraftDocument } from '../domain/draft.ts';
import type { Image } from '../domain/media.ts';
import { toDocument } from './dto.ts';

const galleryDto = z.strictObject({
  pageId: z.uuid(),
  path: z.string(),
  locale: localeSchema,
  title: z.string(),
  /** The newest version of the page. Adding photographs names it, so nothing is added to a page that moved on. */
  version: z.int(),
  blockId: z.string(),
  heading: z.string().nullable(),
  /** How many pictures the gallery shows in the page's newest content. */
  pictures: z.int(),
});
export type GalleryDto = z.infer<typeof galleryDto>;

interface Gallery {
  id: string;
  heading: string | null;
  /** The library pictures it shows, by their public names. */
  refs: string[];
  pictures: number;
}

type DraftBlock = DraftDocument['blocks'][number];

const text = (value: DraftBlock[string] | undefined): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

/** A gallery as a working copy holds it, read without trusting its shape. */
function galleryOf(block: DraftBlock): Gallery | undefined {
  const id = text(block.id);
  if (block.type !== 'portfolio' || id === null) return undefined;
  const images = Array.isArray(block.images) ? block.images : [];
  const refs = images.flatMap((image) =>
    typeof image === 'object' &&
    image !== null &&
    !Array.isArray(image) &&
    image.source === 'library' &&
    typeof image.ref === 'string'
      ? [image.ref]
      : [],
  );
  return { id, heading: text(block.heading), refs, pictures: images.length };
}

export const pageGalleries = defineCommand({
  name: 'page.galleries',
  summary: 'List the galleries on the pages of the site: the places a photograph can be added to.',
  input: z.strictObject({}),
  output: z.strictObject({ galleries: z.array(galleryDto) }),
  permission: 'site:read',
  effect: 'read',
  async handler(ctx) {
    const galleries: GalleryDto[] = [];
    for (const { page } of await queries.site.listPages(ctx.tx)) {
      const latest = await queries.site.latestPageVersion(ctx.tx, page.id);
      if (latest === undefined) continue;
      const draft = await queries.pageDrafts.findPageDraft(ctx.tx, page.id);
      const blocks: DraftBlock[] =
        draft === undefined
          ? draftDocumentSchema.shape.blocks.parse(
              JSON.parse(JSON.stringify(readPageBlocks(latest))),
            )
          : draftDocumentSchema.parse(draft.document).blocks;
      for (const block of blocks) {
        const gallery = galleryOf(block);
        if (gallery === undefined) continue;
        galleries.push({
          pageId: page.id,
          path: page.path,
          locale: localeSchema.parse(page.locale),
          title: latest.title,
          version: latest.version,
          blockId: gallery.id,
          heading: gallery.heading,
          pictures: gallery.pictures,
        });
      }
    }
    return { galleries };
  },
});

/**
 * The chosen photographs as a gallery takes them, without those it shows
 * already. In the order they were uploaded, whatever order they were chosen in:
 * an id made later sorts later. The library lists the newest first, which is
 * the wrong way round for a series of photographs.
 */
async function additionsFor(
  tx: StudioTx,
  assetIds: readonly string[],
  shown: ReadonlySet<string>,
): Promise<Image[]> {
  const taken = new Set(shown);
  const additions: Image[] = [];
  for (const assetId of [...new Set(assetIds)].sort()) {
    const asset = await queries.media.findAsset(tx, assetId);
    if (asset === undefined || asset.deletedAt !== null) {
      throw new CommandError('not_found', 'asset');
    }
    if (asset.status !== 'ready') throw new CommandError('conflict', 'picture_not_ready');
    // A picture on a public page always says in words what it shows.
    if (asset.alt === null) throw new CommandError('conflict', 'alt_missing');
    if (taken.has(asset.publicId)) continue;
    taken.add(asset.publicId);
    additions.push({ source: 'library', ref: asset.publicId, alt: asset.alt });
  }
  if (additions.length === 0) throw new CommandError('conflict', 'already_shown');
  return additions;
}

/** Somebody is editing the page: the photographs join what they typed. */
async function addToWorkingCopy(
  ctx: CommandContext,
  draft: queries.pageDrafts.PageDraft,
  blockId: string,
  assetIds: readonly string[],
): Promise<number> {
  const document = draftDocumentSchema.parse(draft.document);
  const block = document.blocks.find((candidate) => candidate.id === blockId);
  if (block === undefined) throw new CommandError('not_found', 'block');
  const gallery = galleryOf(block);
  if (gallery === undefined) throw new CommandError('conflict', 'not_a_gallery');

  const additions = await additionsFor(ctx.tx, assetIds, new Set(gallery.refs));
  if (gallery.pictures + additions.length > MAX_GALLERY_PICTURES) {
    throw new CommandError('conflict', 'gallery_full');
  }
  const images = Array.isArray(block.images) ? block.images : [];
  const next = draftDocumentSchema.safeParse({
    ...document,
    blocks: document.blocks.map((candidate) =>
      candidate === block ? { ...block, images: [...images, ...additions] } : candidate,
    ),
  });
  if (!next.success) throw new CommandError('conflict', 'gallery_full');

  const saved = await queries.pageDrafts.rewritePageDraft(ctx.tx, {
    pageId: draft.pageId,
    revision: draft.revision,
    document: next.data,
    updatedByType: ctx.actor.kind,
    updatedById: actorId(ctx.actor),
    now: ctx.now,
  });
  // The editor saved in this very moment. Nothing was added; the person can ask again.
  if (saved === undefined) throw new CommandError('conflict', 'stale_draft');
  return additions.length;
}

export const pageAddPictures = defineCommand({
  name: 'page.add-pictures',
  summary:
    'Add photographs from the library to a gallery on a page: into its working copy, or as a new draft version.',
  input: z.strictObject({
    pageId: z.uuid(),
    blockId: z.string().min(1).max(40),
    /** The version the person was looking at. If somebody saved in between, nothing is added. */
    baseVersion: z.int().min(1),
    assetIds: z.array(z.uuid()).min(1).max(MAX_GALLERY_PICTURES),
  }),
  output: z.strictObject({
    pageId: z.uuid(),
    /** The page's newest version: a new one, unless the photographs went into the working copy. */
    version: z.int(),
    /** How many were added. A photograph the gallery already shows is not added twice. */
    added: z.int(),
    /** Whether they went into the page's working copy, where somebody's typing waits. */
    draft: z.boolean(),
  }),
  permission: 'site:edit',
  effect: 'draft',
  async handler(ctx, input) {
    const latest = await queries.site.latestPageVersion(ctx.tx, input.pageId);
    if (latest === undefined) throw new CommandError('not_found', 'page');
    if (latest.version !== input.baseVersion) throw new CommandError('conflict', 'stale_version');
    ctx.entity('page', input.pageId);

    const draft = await queries.pageDrafts.findPageDraft(ctx.tx, input.pageId);
    if (draft !== undefined) {
      const added = await addToWorkingCopy(ctx, draft, input.blockId, input.assetIds);
      return { pageId: input.pageId, version: latest.version, added, draft: true };
    }

    const document = toDocument(latest);
    const gallery = document.blocks.find((block) => block.id === input.blockId);
    if (gallery === undefined) throw new CommandError('not_found', 'block');
    if (gallery.type !== 'portfolio') throw new CommandError('conflict', 'not_a_gallery');

    const shown = gallery.images.flatMap((image) =>
      image.source === 'library' ? [image.ref] : [],
    );
    const additions = await additionsFor(ctx.tx, input.assetIds, new Set(shown));
    const next = pageDocumentSchema.safeParse({
      ...document,
      blocks: document.blocks.map((block) =>
        block.id === gallery.id ? { ...gallery, images: [...gallery.images, ...additions] } : block,
      ),
    });
    // The only rule adding pictures can break is the most a gallery may hold.
    if (!next.success) throw new CommandError('conflict', 'gallery_full');

    try {
      const saved = await queries.site.insertPageVersion(ctx.tx, {
        studioId: ctx.studioId,
        pageId: input.pageId,
        version: latest.version + 1,
        schemaVersion: PAGE_SCHEMA_VERSION,
        ...next.data,
        createdByType: ctx.actor.kind,
        createdById: actorId(ctx.actor),
      });
      return {
        pageId: input.pageId,
        version: saved.version,
        added: additions.length,
        draft: false,
      };
    } catch (error) {
      // Two changes based on the same version, at the same moment: the second is stale.
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'stale_version');
      throw error;
    }
  },
});
