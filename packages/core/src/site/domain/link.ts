/**
 * Where a button or a text link on a public page may lead:
 *   /prices        another page of the same site
 *   #faq           a block on the same page
 *   https://…      another site
 *   mailto: tel:   the studio's own address or number
 * Nothing else. In particular no `javascript:` and no plain `http:`.
 */
import { z } from 'zod';

const INTERNAL = /^\/(?!\/)[A-Za-z0-9\-._~/%#?=&+]*$/;
const ANCHOR = /^#[a-z][a-z0-9-]*$/;
const OUTSIDE = ['https:', 'mailto:', 'tel:'];

export function isAllowedHref(value: string): boolean {
  if (value.startsWith('/')) return INTERNAL.test(value);
  if (value.startsWith('#')) return ANCHOR.test(value);
  if (!URL.canParse(value)) return false;
  return OUTSIDE.includes(new URL(value).protocol);
}

export const hrefSchema = z.string().trim().min(1).max(500).refine(isAllowedHref, 'link_invalid');
