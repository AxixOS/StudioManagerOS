/**
 * The address of a page on a studio's own host, e.g. `/` or `/en/prices`.
 *
 * One spelling per address: lower-case words joined by hyphens, no trailing
 * slash. Two hyphens in a row are allowed: an address an old site ranks with
 * keeps its spelling when it moves (ADR 0062). The old system answered every spelling of every path with the
 * homepage; here an address either is a page or is a 404.
 */
import { z } from 'zod';

export const PATH_MAX_LENGTH = 200;
export const PATH_MAX_DEPTH = 5;

/**
 * First segments a page may not use, because the studio's host serves
 * something else there now or in a later phase.
 */
export const RESERVED_SEGMENTS: readonly string[] = ['api', 'demo-media', 'media', 'portal'];

const PATH = /^(\/|(\/[a-z0-9]+(-+[a-z0-9]+)*)+)$/;

export const pagePathSchema = z
  .string()
  .max(PATH_MAX_LENGTH, 'path_too_long')
  .regex(PATH, 'path_invalid')
  .refine((path) => path.split('/').length - 1 <= PATH_MAX_DEPTH, 'path_too_deep')
  .refine((path) => !RESERVED_SEGMENTS.includes(path.split('/')[1] ?? ''), 'path_reserved');

/** The address a request asked for, or `undefined` if no page can have it. */
export function pagePathFrom(segments: readonly string[] | undefined): string | undefined {
  const parsed = pagePathSchema.safeParse(`/${(segments ?? []).join('/')}`);
  return parsed.success ? parsed.data : undefined;
}

/** `/a/b/c` → `['/a', '/a/b']`: the addresses above a page, nearest last. */
export function pathsAbove(path: string): string[] {
  const segments = path.split('/').filter((segment) => segment !== '');
  return segments.slice(0, -1).map((_, index) => `/${segments.slice(0, index + 1).join('/')}`);
}
