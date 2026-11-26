/**
 * The reads behind every public page. They are the only commands open to the
 * public site.
 *
 * `site.view-page` and `site.view-map` see live versions only: a draft cannot
 * come back from them, whatever the address.
 *
 * `site.preview-page` shows the newest versions instead, and only to somebody
 * who holds the secret of the site's current preview link. Without it the
 * answer is "no such page", the same as for any address that does not exist.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, type CommandContext } from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { libraryRefsOf, type Block } from '../domain/blocks.ts';
import {
  isInSeason,
  localDate,
  pageKindSchema,
  readPageBlocks,
  type PageDocument,
} from '../domain/document.ts';
import { footerIn } from '../domain/footer.ts';
import { lookOrDefault } from '../domain/look.ts';
import { photographPaths } from '../domain/media.ts';
import {
  alternatesOf,
  homesOf,
  localeForPath,
  menuOf,
  trailOf,
  type LocalePath,
} from '../domain/outline.ts';
import { pagePathSchema } from '../domain/path.ts';
import { legalPage } from '../domain/legal-texts.ts';
import { LEGAL_PAGE_KINDS, legalPageAt, legalPath, type LegalPageKind } from '../domain/legal.ts';
import { postsFor } from '../domain/posts.ts';
import { siteMapDto, sitePageDto, type SitePageDto } from './dto.ts';
import { storedLegalProfile } from './legal.ts';
import { picturesFor } from './pictures.ts';
import { previewIsOpen } from './whole-site.ts';

const withLocale = (entries: LocalePath[]): { locale: 'de' | 'en'; path: string }[] =>
  entries.map((entry) => ({ locale: localeSchema.parse(entry.locale), path: entry.path }));

/** The host a studio's site is served on. A studio without one has no public site. */
async function hostOf(ctx: CommandContext): Promise<string> {
  const host = await queries.site.findPrimaryHost(ctx.tx);
  if (host === undefined) throw new CommandError('not_found', 'site');
  return host;
}

/**
 * The legal pages a site has: the imprint and the privacy policy, and the
 * booking terms while something can be booked on it (ADR 0049).
 */
async function legalKindsOf(ctx: CommandContext): Promise<LegalPageKind[]> {
  const booking = (await queries.booking.listBookingTypes(ctx.tx)).some((type) => type.bookable);
  return LEGAL_PAGE_KINDS.filter((kind) => kind !== 'terms' || booking);
}

/** What an answer needs of the page it shows: a stored page, or a legal page made from the profile. */
type ShownPage = Pick<
  queries.site.Page,
  'groupId' | 'locale' | 'kind' | 'path' | 'navOrder' | 'firstPublishedAt'
>;

interface Shown {
  page: ShownPage;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  blocks: Block[];
  updatedAt: Date;
}

/**
 * The site's frame around `shown`, or around nothing. `lines` are the pages
 * the answer may know of: its menu, its trail and its other languages come
 * from them and from nowhere else.
 */
async function answer(
  ctx: CommandContext,
  lines: queries.site.PublishedPageLine[],
  address: string,
  shown: Shown | undefined,
): Promise<SitePageDto> {
  const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
  if (studio === undefined) throw new CommandError('not_found', 'site');
  const host = await hostOf(ctx);
  const settings = await queries.site.findSiteSettings(ctx.tx);
  const look = lookOrDefault(settings);
  const profile = storedLegalProfile(settings);
  const today = localDate(ctx.now, studio.timeZone);
  const locale = localeSchema.parse(
    shown?.page.locale ?? localeForPath(lines, address, studio.defaultLocale),
  );
  const homes = withLocale(homesOf(lines));
  const home = homes.find((entry) => entry.locale === locale);
  const kinds = profile === null || home === undefined ? [] : await legalKindsOf(ctx);
  const site = {
    name: studio.name,
    host,
    look,
    locale,
    homes,
    // A landing page shows no menu: the one thing it asks for is the only way on.
    menu: shown?.page.kind === 'landing' ? [] : menuOf(lines, locale),
    year: Number(today.slice(0, 4)),
    // The legal pages in this language, once the studio has given its profile.
    legal:
      profile === null || home === undefined
        ? []
        : (kinds.map((kind) => ({
            title: legalPage(kind, locale, profile, { analytics: false }).title,
            path: legalPath(home.path, locale, kind),
          })) satisfies { title: string; path: string }[]),
    // The booking terms, which a booking form links to.
    terms:
      home === undefined || !kinds.includes('terms') ? null : legalPath(home.path, locale, 'terms'),
    analyticsId: settings?.analyticsId ?? null,
    footer: footerIn(settings?.footer, locale),
  };
  if (shown === undefined) return { site, page: null };

  const self = { ...shown.page, title: shown.title };
  const blocks = shown.blocks.filter((block) => isInSeason(block, today));
  // A list of posts shows as many as the longest list on the page asks for.
  const listed = Math.max(
    0,
    ...blocks.flatMap((block) => (block.type === 'posts' ? [block.limit] : [])),
  );
  return {
    site,
    page: {
      locale,
      kind: pageKindSchema.parse(shown.page.kind),
      path: shown.page.path,
      title: shown.title,
      seoTitle: shown.seoTitle,
      seoDescription: shown.seoDescription,
      blocks,
      pictures: await picturesFor(ctx.tx, blocks),
      updatedAt: shown.updatedAt.toISOString(),
      // The day, not the moment: a post written late in the evening in Vienna is from that day.
      published:
        shown.page.firstPublishedAt === null
          ? null
          : localDate(shown.page.firstPublishedAt, studio.timeZone),
      posts:
        listed === 0
          ? []
          : postsFor(lines, {
              locale,
              limit: listed,
              except: shown.page.path,
              timeZone: studio.timeZone,
            }),
      trail: trailOf(lines, self),
      alternates: withLocale(alternatesOf(lines, self)),
    },
  };
}

/**
 * The imprint or the privacy policy at `address`, made from the studio's legal
 * profile (plan decision 9), or nothing when the address is no legal page or
 * the studio has given no profile.
 */
async function legalShown(
  ctx: CommandContext,
  lines: queries.site.PublishedPageLine[],
  address: string,
): Promise<Shown | undefined> {
  const settings = await queries.site.findSiteSettings(ctx.tx);
  const profile = storedLegalProfile(settings);
  const at = legalPageAt(withLocale(homesOf(lines)), address);
  if (settings === undefined || profile === null || at === undefined) return undefined;
  if (!(await legalKindsOf(ctx)).includes(at.kind)) return undefined;
  const made = legalPage(at.kind, at.locale, profile, { analytics: settings.analyticsId !== null });
  return {
    page: {
      groupId: `legal-${at.kind}`,
      locale: at.locale,
      kind: 'page',
      path: address,
      navOrder: null,
      firstPublishedAt: null,
    },
    title: made.title,
    seoTitle: null,
    seoDescription: null,
    blocks: made.blocks,
    updatedAt: settings.updatedAt,
  };
}

/**
 * What the site shows at one address. `which` chooses the versions: the live
 * ones for the public, or the newest ones for a preview. Everything else about
 * the answer is the same, so a preview is the page as it will be.
 */
async function pageAt(
  ctx: CommandContext,
  address: string,
  which: 'live' | 'newest',
): Promise<SitePageDto> {
  const lines =
    which === 'live'
      ? await queries.site.listPublishedPages(ctx.tx)
      : await queries.site.listLatestPages(ctx.tx);
  const path = pagePathSchema.safeParse(address);
  const find = which === 'live' ? queries.site.findPublishedPage : queries.site.findLatestPage;
  const found = path.success ? await find(ctx.tx, path.data) : undefined;
  // A page of the studio's own at a legal address wins: the generated one stands only where none does.
  if (found === undefined)
    return answer(ctx, lines, address, await legalShown(ctx, lines, address));

  const { page, version } = found;
  return answer(ctx, lines, address, {
    page,
    title: version.title,
    seoTitle: version.seoTitle,
    seoDescription: version.seoDescription,
    blocks: readPageBlocks(version),
    updatedAt: which === 'live' ? (page.publishedAt ?? version.createdAt) : version.createdAt,
  });
}

/**
 * A page as its working copy would look, among the newest versions of the other
 * pages. For the editor: nobody without an account is ever answered with this.
 */
export async function draftView(
  ctx: CommandContext,
  page: queries.site.Page,
  document: PageDocument,
): Promise<SitePageDto> {
  const lines = (await queries.site.listLatestPages(ctx.tx)).map((line) =>
    // The menu shows the title as it is being typed.
    line.id === page.id ? { ...line, title: document.title } : line,
  );
  return answer(ctx, lines, page.path, { page, ...document, updatedAt: ctx.now });
}

export const siteViewPage = defineCommand({
  name: 'site.view-page',
  summary: 'Read what the public site shows at one address: a live page, or that there is none.',
  // Any text may arrive in an address. What is not a live page's address has no page.
  input: z.strictObject({ path: z.string().max(2000) }),
  output: sitePageDto,
  permission: 'site:read',
  effect: 'read',
  exposure: { site: true },
  handler: (ctx, input) => pageAt(ctx, input.path, 'live'),
});

export const sitePreviewPage = defineCommand({
  name: 'site.preview-page',
  summary: 'Read a page as its newest version shows it, for the holder of the site’s preview link.',
  input: z.strictObject({ path: z.string().max(2000), token: z.string().max(200) }),
  output: sitePageDto,
  permission: 'site:read',
  effect: 'read',
  exposure: { site: true },
  // The secret is never written down: not in a log and not in an audit entry.
  redact: ({ path }) => ({ path }),
  async handler(ctx, input) {
    if (!(await previewIsOpen(ctx.tx, input.token, ctx.now))) {
      throw new CommandError('not_found', 'preview');
    }
    return pageAt(ctx, input.path, 'newest');
  },
});

export const siteViewMap = defineCommand({
  name: 'site.view-map',
  summary:
    'List every live page of the public site with the photographs it shows, for its sitemap.',
  input: z.strictObject({}),
  output: siteMapDto,
  permission: 'site:read',
  effect: 'read',
  exposure: { site: true },
  async handler(ctx) {
    const host = await hostOf(ctx);
    const live = await queries.site.listPublishedPages(ctx.tx);

    // The photographs of each page are those of its live version. A page leaves
    // a block out while it is out of season, but the one kind of block that has
    // a season shows no picture, so there is nothing to leave out here.
    const shown = new Map(
      (await queries.site.listPublishedContent(ctx.tx)).map((content) => [
        content.pageId,
        readPageBlocks(content),
      ]),
    );
    const pictures = await picturesFor(ctx.tx, [...shown.values()].flat());
    return {
      host,
      pages: live.map((page) => ({
        locale: localeSchema.parse(page.locale),
        path: page.path,
        updatedAt: page.publishedAt.toISOString(),
        alternates: withLocale(alternatesOf(live, page)),
        photographs: photographPaths(libraryRefsOf(shown.get(page.id) ?? []), pictures),
      })),
    };
  },
});
