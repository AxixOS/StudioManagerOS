/**
 * The old system's blog posts, galleries and gallery photographs, as this one
 * takes them (ADR 0062). A post's HTML is turned into blocks by the jobs app;
 * a photograph's bytes are copied from the old object store by a job. Pure code.
 */
import { z } from 'zod';
import { fileNameSchema, UPLOAD_TYPES, type UploadType } from '../../media/domain/assets.ts';
import {
  clip,
  instant,
  oldId,
  parseRow,
  required,
  skip,
  text,
  type MapContext,
  type Mapped,
} from './map-shared.ts';

// ── Blog posts ──────────────────────────────────────────────────────────────

/** A post page, before its HTML is blocks: `page.create` with kind `post`, then its publication. */
export interface PostValue {
  /** `/blog/<slug>`, the slug exactly as the old system had it. */
  path: string;
  locale: 'de' | 'en';
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  /** When it first went public; `null`: it was never public, and stays a draft. */
  publishedAt: Date | null;
  html: string;
  /** What had to be cut to fit (codes). */
  problems: string[];
}

const oldPost = z.object({
  id: oldId,
  title: required,
  slug: required,
  content: text,
  content_html: text,
  excerpt: text,
  published: z.boolean().nullish(),
  published_at: instant.nullish(),
  status: text,
  meta_description: text,
  seo_title: text,
  created_at: instant.nullish(),
});

/** Words that say a title is German; without one it is in the studio's own language. */
const GERMAN = /[äöüß]|\b(und|mit|für|fuer|wien|im|der|die|das|ein|eine|euch|tipps)\b/i;
const ENGLISH = /\b(the|and|with|for|vienna|your|how|what|session|photos?)\b/i;

export function mapPost(row: Record<string, unknown>, context: MapContext): Mapped<PostValue> {
  const parsed = parseRow(oldPost, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  // The address is kept exactly: it is what search engines know. Two hyphens in a row included.
  if (!/^[a-z0-9]+(-+[a-z0-9]+)*$/.test(old.slug)) return skip('slug_invalid');
  const html = old.content_html ?? old.content;
  if (html === null) return skip('no_content');
  const public_ = old.published === true || (old.status ?? '').toLowerCase() === 'published';
  const problems: string[] = [];
  const title = clip(old.title, 80);
  if (title !== old.title) problems.push('title_cut');
  const seoTitle = old.seo_title === null ? null : clip(old.seo_title, 70);
  if (seoTitle !== old.seo_title) problems.push('seo_title_cut');
  const description = old.meta_description ?? old.excerpt;
  const seoDescription = description === null ? null : clip(description, 200);
  if (seoDescription !== description) problems.push('seo_description_cut');
  const words = `${old.title} ${old.slug.replaceAll('-', ' ')}`;
  const locale = GERMAN.test(words) ? 'de' : ENGLISH.test(words) ? 'en' : context.locale;
  return {
    ok: true,
    value: {
      path: `/blog/${old.slug}`,
      locale,
      title,
      seoTitle,
      seoDescription,
      publishedAt: public_ ? (old.published_at ?? old.created_at ?? null) : null,
      html,
      problems,
    },
    needs: {},
  };
}

// ── Galleries ───────────────────────────────────────────────────────────────

/** `queries.galleries.insertGallery` without the studio, the client's new id and its `ref`. */
export interface GalleryValue {
  title: string;
  watermark: boolean;
  downloads: 'original' | 'none';
  selecting: boolean;
  selectionMax: null;
  openUntil: Date | null;
  sentAt: null;
  createdAt: Date | undefined;
  updatedAt: Date | undefined;
}

export interface GalleryNeeds {
  clientOldId: string;
  /** Its name in the portal's addresses: 32 random hex characters, made by the command. */
  ref: 'random';
}

const oldGallery = z.object({
  id: oldId,
  title: required,
  client_id: oldId.nullish(),
  download_enabled: z.boolean().nullish(),
  visible_watermark: z.boolean().nullish(),
  expires_at: instant.nullish(),
  created_at: instant.nullish(),
  updated_at: instant.nullish(),
});

export function mapGallery(row: Record<string, unknown>): Mapped<GalleryValue, GalleryNeeds> {
  const parsed = parseRow(oldGallery, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  // A gallery here belongs to one client; one of the old system's without a client has nobody to show it to.
  if (old.client_id == null) return skip('no_client');
  const watermark = old.visible_watermark === true;
  return {
    ok: true,
    value: {
      title: old.title,
      watermark,
      // A watermarked gallery has no downloads: the database refuses the other.
      downloads: watermark || old.download_enabled === false ? 'none' : 'original',
      selecting: true,
      selectionMax: null,
      openUntil: old.expires_at ?? null,
      // Sending is a proposal here: an old gallery has not been sent through this system.
      sentAt: null,
      createdAt: old.created_at ?? undefined,
      updatedAt: old.updated_at ?? undefined,
    },
    needs: { clientOldId: old.client_id, ref: 'random' },
  };
}

// ── Gallery photographs ─────────────────────────────────────────────────────

/** An asset of purpose `gallery` (`queries.media.insertAsset`) without its ids, and its place. */
export interface GalleryImageValue {
  fileName: string;
  contentType: UploadType;
  /** `null` where the old row did not say: the copy job measures it. */
  byteSize: number | null;
  purpose: 'gallery';
  alt: string | null;
  position: number;
}

export interface GalleryImageNeeds {
  galleryOldId: string;
  /** Where the copy job reads the bytes: the old row's address of the file in the old store. */
  source: string;
  /** The asset's id, public name and key are made by the command; the bytes arrive later. */
  asset: 'new_ids';
}

const oldImage = z.object({
  id: oldId,
  gallery_id: oldId,
  filename: required,
  url: required,
  title: text,
  description: text,
  sort_order: z.number().int().nullish(),
  size_bytes: z.number().int().nullish(),
  content_type: text,
});

const BY_EXTENSION: Record<string, UploadType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export function mapGalleryImage(
  row: Record<string, unknown>,
): Mapped<GalleryImageValue, GalleryImageNeeds> {
  const parsed = parseRow(oldImage, row);
  if (!parsed.ok) return parsed;
  const old = parsed.row;
  const extension = /\.([a-z0-9]+)$/i.exec(old.filename)?.[1]?.toLowerCase() ?? '';
  const named = (old.content_type ?? '').toLowerCase();
  const contentType = (UPLOAD_TYPES as readonly string[]).includes(named)
    ? (named as UploadType)
    : BY_EXTENSION[extension];
  // A RAW file or a video is no photograph this pipeline can show.
  if (contentType === undefined) return skip('not_a_photograph');
  // The name is shown, never used as a path: the upload's own rule for it.
  const fileName = fileNameSchema.safeParse(clip(old.filename, 255));
  if (!fileName.success) return skip('file_name_invalid');
  return {
    ok: true,
    value: {
      fileName: fileName.data,
      contentType,
      byteSize: old.size_bytes != null && old.size_bytes > 0 ? old.size_bytes : null,
      purpose: 'gallery',
      // What the studio wrote under a photograph is what it shows; a title alone is a file's name.
      alt: old.description === null ? null : clip(old.description, 1000),
      position: Math.max(0, old.sort_order ?? 0),
    },
    needs: { galleryOldId: old.gallery_id, source: old.url, asset: 'new_ids' },
  };
}
