/**
 * Writing the old system's blog posts, galleries and gallery photographs (ADR
 * 0062). A post is a page of kind `post` at its old address, its first version
 * waiting to go live with the rest of the site; a photograph is an asset whose
 * bytes a job copies from the old store afterwards. Nothing is sent.
 */
import { queries } from '@studio/db';
import { PHOTOS_MAX } from '../../galleries/domain/galleries.ts';
import { publicToken, uuidv7 } from '../../kernel/index.ts';
import { originalKey } from '../../media/domain/assets.ts';
import { PAGE_SCHEMA_VERSION, pageDocumentSchema } from '../../site/domain/document.ts';
import { pagePathSchema } from '../../site/domain/path.ts';
import {
  blocksFromOutline,
  type GalleryImageNeeds,
  type GalleryImageValue,
  type GalleryNeeds,
  type GalleryValue,
  type Line,
  type PostValue,
} from '../domain/index.ts';
import { author, skipped, targetOf, type WriteContext, type Written } from './writers-shared.ts';

/** A post as the jobs app hands it over: the mapped row, its HTML read into an outline. */
export type PostWithOutline = PostValue & { outline: Line[] };

export async function writePost(w: WriteContext, value: PostWithOutline): Promise<Written> {
  const path = pagePathSchema.safeParse(value.path);
  if (!path.success) return skipped('path_invalid');
  if ((await queries.site.findPageByPath(w.ctx.tx, path.data)) !== undefined) {
    return skipped('path_taken');
  }
  // The post's own title opens it; a reviews slot has nothing to fill in a post.
  const body = blocksFromOutline(value.outline, { hero: false }).blocks.filter(
    (block) => block.type !== 'reviews',
  );
  const document = pageDocumentSchema.safeParse({
    title: value.title,
    seoTitle: value.seoTitle,
    seoDescription: value.seoDescription,
    blocks: [
      { type: 'hero', id: 'hero', heading: value.title.slice(0, 120), actions: [] },
      ...body,
    ],
  });
  if (!document.success) {
    return skipped(`document_invalid:${document.error.issues[0]?.message ?? 'invalid'}`);
  }
  const page = await queries.site.insertPage(w.ctx.tx, {
    studioId: w.ctx.studioId,
    groupId: uuidv7(w.ctx.now),
    locale: value.locale,
    kind: 'post',
    path: path.data,
    navOrder: null,
  });
  await queries.site.insertPageVersion(w.ctx.tx, {
    studioId: w.ctx.studioId,
    pageId: page.id,
    version: 1,
    schemaVersion: PAGE_SCHEMA_VERSION,
    ...document.data,
    ...author(w),
  });
  // The day it first went public is the old one: the blog keeps its order and its dates.
  if (value.publishedAt !== null) {
    await queries.site.setFirstPublished(w.ctx.tx, page.id, value.publishedAt);
  }
  return { targetId: page.id };
}

export async function writeGallery(
  w: WriteContext,
  value: GalleryValue,
  needs: GalleryNeeds,
): Promise<Written> {
  const clientId = await targetOf(w, 'crm_clients', needs.clientOldId);
  if (clientId === undefined) return skipped('client_not_imported');
  const gallery = await queries.galleries.insertGallery(w.ctx.tx, {
    ...value,
    clientId,
    ref: publicToken(),
    studioId: w.ctx.studioId,
  });
  return { targetId: gallery.id };
}

export async function writeGalleryImage(
  w: WriteContext,
  value: GalleryImageValue,
  needs: GalleryImageNeeds,
): Promise<Written> {
  const galleryId = await targetOf(w, 'galleries', needs.galleryOldId);
  if (galleryId === undefined) return skipped('gallery_not_imported');
  // An asset says how large it is before its bytes arrive; the old row did not.
  if (value.byteSize === null) return skipped('size_unknown');
  const photos = await queries.galleries.photosOf(w.ctx.tx, galleryId);
  if (photos.length >= PHOTOS_MAX) return skipped('gallery_full');
  // As `gallery.begin-upload` records a photograph about to arrive; a job brings the bytes.
  const id = uuidv7(w.ctx.now);
  const asset = await queries.media.insertAsset(w.ctx.tx, {
    id,
    studioId: w.ctx.studioId,
    publicId: publicToken(),
    fileName: value.fileName,
    contentType: value.contentType,
    byteSize: value.byteSize,
    originalKey: originalKey(w.ctx.studioId, id),
    alt: value.alt,
    purpose: 'gallery',
    ...author(w),
  });
  await queries.galleries.addPhoto(w.ctx.tx, {
    studioId: w.ctx.studioId,
    galleryId,
    assetId: asset.id,
  });
  return { targetId: asset.id };
}
