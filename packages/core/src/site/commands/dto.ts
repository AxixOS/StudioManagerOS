/**
 * What leaves the command layer about a site. Every shape is an explicit field
 * list (non-negotiable 7); the two public ones carry no ids, no drafts and
 * nothing about who wrote what.
 */
import type { queries } from '@studio/db';
import { z } from 'zod';
import { localeSchema } from '../../studios/domain/settings.ts';
import { blockSchema } from '../domain/blocks.ts';
import {
  pageDocumentSchema,
  pageKindSchema,
  readPageBlocks,
  type PageDocument,
} from '../domain/document.ts';
import { lookSchema } from '../domain/look.ts';
import { richTextSchema } from '../domain/rich-text.ts';
import { pictureMapSchema } from '../domain/media.ts';

/** One page as the admin lists it. */
export const pageLineDto = z.strictObject({
  id: z.uuid(),
  /** Shared by the same page in other languages. */
  groupId: z.uuid(),
  locale: localeSchema,
  kind: pageKindSchema,
  path: z.string(),
  title: z.string(),
  navOrder: z.int().nullable(),
  latestVersion: z.int(),
  /** The version the public sees, or `null` while the page is not live. */
  publishedVersion: z.int().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  /** Whether somebody's typing waits in the page's working copy, newer than every version. */
  draft: z.boolean(),
  /** A publication approved for a later moment: which version, and when. */
  scheduled: z.strictObject({ version: z.int(), at: z.iso.datetime() }).nullable(),
});
export type PageLineDto = z.infer<typeof pageLineDto>;

export function toPageLineDto(
  summary: queries.site.PageSummary,
  draft: boolean,
  schedule: queries.pageSchedules.ScheduleLine | undefined,
): PageLineDto {
  const { page, latest, publishedVersion } = summary;
  return {
    id: page.id,
    groupId: page.groupId,
    locale: localeSchema.parse(page.locale),
    kind: pageKindSchema.parse(page.kind),
    path: page.path,
    title: latest.title,
    navOrder: page.navOrder,
    latestVersion: latest.version,
    publishedVersion,
    publishedAt: page.publishedAt?.toISOString() ?? null,
    draft,
    scheduled:
      schedule === undefined
        ? null
        : { version: schedule.version, at: schedule.publishAt.toISOString() },
  };
}

/** One version of a page with everything in it, for the admin. */
export const pageVersionDto = z.strictObject({
  pageId: z.uuid(),
  locale: localeSchema,
  path: z.string(),
  version: z.int(),
  /** Whether this very version is the one the public sees. */
  live: z.boolean(),
  document: pageDocumentSchema,
});
export type PageVersionDto = z.infer<typeof pageVersionDto>;

export function toDocument(version: queries.site.PageVersion): PageDocument {
  return {
    title: version.title,
    seoTitle: version.seoTitle,
    seoDescription: version.seoDescription,
    blocks: readPageBlocks(version),
  };
}

const pageLink = z.strictObject({ title: z.string(), path: z.string() });
const localePath = z.strictObject({ locale: localeSchema, path: z.string() });

/**
 * Everything the public site needs to answer one address. Public.
 *
 * The site's frame is always there. The page is `null` when nothing is live at
 * the address, so a "not found" page still has the studio's look, its menu and
 * its language.
 */
export const sitePageDto = z.strictObject({
  site: z.strictObject({
    name: z.string(),
    /** The host the site is served on. A request on another host is redirected here. */
    host: z.string(),
    look: lookSchema,
    /** The language of this answer: the page's, or the best guess for an address that is not a page. */
    locale: localeSchema,
    /** The homepage of each language the site has. */
    homes: z.array(localePath),
    /** The menu in that language. */
    menu: z.array(pageLink),
    /** The current year in the studio's time zone. */
    year: z.int(),
    /**
     * The legal pages in this language, once the studio has given its profile: the
     * imprint, the privacy policy, and the booking terms while something can be booked.
     */
    legal: z.array(pageLink),
    /** Where the booking terms are, for a booking form to link to; `null` without them. */
    terms: z.string().nullable(),
    /** The studio's analytics ID. A page asks for consent before it loads anything for it. */
    analyticsId: z.string().nullable(),
    /** What the foot of every page says in this language besides the legal links, or `null` (ADR 0062). */
    footer: richTextSchema.nullable(),
  }),
  page: z
    .strictObject({
      locale: localeSchema,
      kind: pageKindSchema,
      path: z.string(),
      title: z.string(),
      seoTitle: z.string().nullable(),
      seoDescription: z.string().nullable(),
      blocks: z.array(blockSchema),
      /** The uploaded pictures those blocks show, by the name the blocks use. No ids, no file names. */
      pictures: pictureMapSchema,
      updatedAt: z.iso.datetime(),
      /**
       * The day the page first went public, in the studio's time zone. A blog
       * post shows it. `null` for a page that never was public (a preview).
       */
      published: z.iso.date().nullable(),
      /**
       * The blog posts a list of posts on this page shows: the site's, in the
       * page's language, newest first. Empty on a page without such a list.
       */
      posts: z.array(
        z.strictObject({
          title: z.string(),
          path: z.string(),
          published: z.iso.date().nullable(),
          description: z.string().nullable(),
        }),
      ),
      /** From the homepage down to the page above this one. */
      trail: z.array(pageLink),
      /** The same page in other languages. */
      alternates: z.array(localePath),
    })
    .nullable(),
});
export type SitePageDto = z.infer<typeof sitePageDto>;

/** Every live page of a site, for its sitemap. Public. */
export const siteMapDto = z.strictObject({
  host: z.string(),
  pages: z.array(
    z.strictObject({
      locale: localeSchema,
      path: z.string(),
      updatedAt: z.iso.datetime(),
      alternates: z.array(localePath),
      /**
       * Each photograph of the studio that the page shows, once, in the page's
       * order: where its largest size lies below the address the public reads
       * pictures from. No id and no file name.
       */
      photographs: z.array(z.string().max(200)),
    }),
  ),
});
export type SiteMapDto = z.infer<typeof siteMapDto>;
