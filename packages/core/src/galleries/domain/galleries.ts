/**
 * The rules of a gallery (ADR 0054) that need no database: its settings,
 * whether it is open, where its private sizes lie, what a download is called,
 * and what a ZIP holds.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { instantIn } from '../../site/domain/schedule.ts';

/** A gallery is open this long from its first send, unless the studio chose a date (Matt, 23 Nov 2026). */
export const OPEN_DAYS = 90;
/** The client is reminded this many days before the gallery closes. */
export const REMIND_DAYS_BEFORE = 7;
/** How many guests a client may add to one gallery. */
export const CLIENT_GUESTS_MAX = 10;
/** A ZIP is kept this long, then erased. */
export const ZIP_KEEP_DAYS = 7;
/** A gallery can hold at most this many photographs. */
export const PHOTOS_MAX = 2000;

export const DOWNLOADS = ['original', 'web', 'none'] as const;
export type Downloads = (typeof DOWNLOADS)[number];

const DAY = 86_400_000;

export const openUntilAfterSend = (sentAt: Date): Date =>
  new Date(sentAt.getTime() + OPEN_DAYS * DAY);
export const remindFrom = (now: Date): Date => new Date(now.getTime() + REMIND_DAYS_BEFORE * DAY);
export const zipsMadeBefore = (now: Date): Date => new Date(now.getTime() - ZIP_KEEP_DAYS * DAY);

export const titleSchema = z.string().trim().min(1, 'title_missing').max(120, 'title_too_long');

/** What the studio sets on a gallery. A watermarked gallery has no downloads: a clean copy of a proof never leaves. */
export const settingsSchema = z
  .strictObject({
    title: titleSchema,
    watermark: z.boolean(),
    downloads: z.enum(DOWNLOADS),
    selecting: z.boolean(),
    selectionMax: z.int().min(1, 'selection_max_too_small').max(10_000).nullable(),
    /** The last day it is open, on the studio's clock; `null`: 90 days from the first send. */
    openUntil: z.iso.date().nullable(),
  })
  .refine((settings) => !settings.watermark || settings.downloads === 'none', {
    message: 'proofs_have_no_downloads',
    path: ['downloads'],
  });
export type Settings = z.infer<typeof settingsSchema>;

export interface GalleryState {
  sentAt: Date | null;
  openUntil: Date | null;
  deletedAt: Date | null;
}

export type Openness = 'draft' | 'open' | 'closed';

/** Whether a client can see a gallery now. Nothing has to run for it to close. */
export function openness(gallery: GalleryState, now: Date): Openness {
  if (gallery.deletedAt !== null) return 'closed';
  if (gallery.sentAt === null) return 'draft';
  if (gallery.openUntil !== null && gallery.openUntil.getTime() <= now.getTime()) return 'closed';
  return 'open';
}

/**
 * The moment a gallery closes when its last open day is `day` on the studio's
 * clock: the start of the next day there.
 */
export function closesAfter(day: string, timeZone: string): Date | undefined {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return undefined;
  const next = new Date(date.getTime() + DAY).toISOString().slice(0, 10);
  return instantIn(`${next}T00:00`, timeZone);
}

/** The last day a gallery is open, on the studio's clock: the day before the moment it closes. */
export function lastOpenDay(openUntil: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(openUntil.getTime() - 1));
}

/** Whether a selection of this many favourites may be sent. */
export function selectionProblem(
  favourites: number,
  max: number | null,
): 'none_picked' | 'too_many' | null {
  if (favourites === 0) return 'none_picked';
  if (max !== null && favourites > max) return 'too_many';
  return null;
}

// ── Where a gallery's files lie ─────────────────────────────────────────────

/** The widths a gallery photograph is shown at, clean; WebP. */
export const SHOW_WIDTHS = [480, 1600, 2400] as const;
/** The widths of the watermarked proofs; WebP. */
export const PROOF_WIDTHS = [480, 1600] as const;
/** The width of the `web` download; JPEG. */
export const WEB_WIDTH = 2400;

/** The widths to make of a picture `width` pixels wide: those it fills, and its own if smaller than the largest. */
export function widthsOf(widths: readonly number[], width: number): number[] {
  const largest = widths[widths.length - 1] ?? width;
  const fitting = widths.filter((candidate) => candidate <= width);
  return width < largest && !fitting.includes(width) ? [...fitting, width] : fitting;
}

export type GallerySize =
  { kind: 'show'; width: number } | { kind: 'proof'; width: number } | { kind: 'web' };

const sizeName = (size: GallerySize): string =>
  size.kind === 'web' ? 'web.jpg' : `${size.kind === 'proof' ? 'proof-' : ''}${size.width}.webp`;

/**
 * Where one size of a gallery photograph lies in the private bucket. A client's
 * browser is sent to a signed address that names this key, so it is made from
 * the photograph's public name, never from an id and never from its file name.
 */
export const gallerySizeKey = (
  publicId: string,
  pipelineVersion: number,
  size: GallerySize,
): string => `galleries/${publicId}/${pipelineVersion}/${sizeName(size)}`;

/** Every size the pipeline makes of a gallery photograph `width` pixels wide. */
export function gallerySizesFor(width: number): GallerySize[] {
  return [
    ...widthsOf(SHOW_WIDTHS, width).map((w): GallerySize => ({ kind: 'show', width: w })),
    ...widthsOf(PROOF_WIDTHS, width).map((w): GallerySize => ({ kind: 'proof', width: w })),
    { kind: 'web' },
  ];
}

/** Where a ZIP lies in the private bucket: under a random name of its own, for the same reason. */
export const zipKey = (name: string): string => `gallery-zips/${name}.zip`;

/** What a ZIP holds, as one value: the photographs in their order, the kind of download and the pipeline's edition. */
export function zipContents(
  assetIds: readonly string[],
  downloads: Exclude<Downloads, 'none'>,
  pipelineVersion: number,
): string {
  return createHash('sha256')
    .update(`${downloads}:${pipelineVersion}:${assetIds.join(',')}`)
    .digest('hex');
}

/** What a downloaded photograph is called: the studio's own file name, or that name as a JPEG for the web size. */
export function downloadName(fileName: string, downloads: Exclude<Downloads, 'none'>): string {
  const safe = fileName.replace(/[\\/:*?"<>|]/g, '_').trim() || 'photo';
  if (downloads === 'original') return safe;
  const dot = safe.lastIndexOf('.');
  return `${dot > 0 ? safe.slice(0, dot) : safe}.jpg`;
}

/** The names inside a ZIP: each photograph's download name, with a number where two would be the same. */
export function zipEntryNames(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    let candidate = name;
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  });
}

/** A ZIP's own name: the gallery's title as a file name. */
export const zipName = (title: string): string =>
  `${title.replace(/[\\/:*?"<>|]/g, '_').trim() || 'gallery'}.zip`;
