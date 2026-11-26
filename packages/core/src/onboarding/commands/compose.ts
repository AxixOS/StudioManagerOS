/**
 * The last step of a run: the draft itself. Pages are written as drafts, the
 * services and lead sources are seeded, and the run ends as `ready`.
 *
 * Nothing here is public. A page that did not exist is created without a live
 * version; a page that exists gets a new version next to the studio's own, and
 * what the public sees does not change (non-negotiable 8: a draft the studio
 * approves, never over the studio's text). Publishing is `site.publish`, a
 * proposal a person approves.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, uuidv7, type CommandContext } from '../../kernel/index.ts';
import { PAGE_SCHEMA_VERSION } from '../../site/domain/document.ts';
import { DEFAULT_LOOK, PALETTE_NAMES } from '../../site/domain/look.ts';
import { assertPicturesReady } from '../../site/commands/pictures.ts';
import { flat } from '../domain/confirm.ts';
import { checkCopy, copyInputFrom, copySchema, type SiteCopy } from '../domain/copy.ts';
import { draftSite, type DraftPage, type DraftPicture } from '../domain/draft.ts';
import { READER, siteFactsSchema, type SiteFacts } from '../domain/facts.ts';
import type { RunSummary } from '../domain/progress.ts';
import { note, runUnderWay } from './work.ts';

/** The reader, as the author of a page version and of a seeded service. */
const AUTHOR = { createdByType: 'system', createdById: 'onboarding' } as const;

/** Where enquiries usually come from. A starting list the studio changes as it likes. */
const LEAD_SOURCES = {
  de: ['Google', 'Instagram', 'Empfehlung', 'Website'],
  en: ['Google', 'Instagram', 'Referral', 'Website'],
} as const;

async function writeDraft(ctx: CommandContext, page: DraftPage): Promise<void> {
  await assertPicturesReady(ctx.tx, page.document.blocks);
  const existing = await queries.site.findPageByPath(ctx.tx, page.path);
  const row =
    existing ??
    (await queries.site.insertPage(ctx.tx, {
      studioId: ctx.studioId,
      groupId: uuidv7(ctx.now),
      locale: page.locale,
      path: page.path,
      navOrder: page.navOrder,
    }));
  const latest =
    existing === undefined ? undefined : await queries.site.latestPageVersion(ctx.tx, row.id);
  await queries.site.insertPageVersion(ctx.tx, {
    studioId: ctx.studioId,
    pageId: row.id,
    version: (latest?.version ?? 0) + 1,
    schemaVersion: PAGE_SCHEMA_VERSION,
    ...page.document,
    ...AUTHOR,
  });
}

/**
 * What the site offers becomes the studio's list, once: a studio that already
 * has a list keeps it. A service gets a price only if the site states exactly
 * one for it, on a line that calls it by the service's own name and adds
 * nothing ("Familienshooting: 290 €"). A price for a variant ("für Teams",
 * "pro Stunde") or one of several is on the draft's price page, and the studio
 * decides which is the service's own.
 */
async function seedOffer(ctx: CommandContext, facts: SiteFacts, locale: string): Promise<number> {
  const has =
    (await queries.offer.listServices(ctx.tx)).length +
    (await queries.offer.listRemovedServices(ctx.tx, 1)).length;
  let seeded = 0;
  if (has === 0) {
    for (const service of facts.services) {
      const [only, ...others] = service.prices;
      await queries.offer.insertService(ctx.tx, {
        studioId: ctx.studioId,
        name: service.name,
        description: service.summary === '' ? null : service.summary,
        price:
          only === undefined ||
          others.length > 0 ||
          only.note !== null ||
          flat(only.label) !== flat(service.name)
            ? null
            : { kind: only.kind, amountMinor: only.amountMinor, currency: only.currency },
        ...AUTHOR,
        now: ctx.now,
      });
      seeded += 1;
    }
  }
  if ((await queries.offer.listLeadSources(ctx.tx)).length === 0) {
    for (const name of LEAD_SOURCES[locale === 'de' ? 'de' : 'en']) {
      await queries.offer.insertLeadSource(ctx.tx, { studioId: ctx.studioId, name, now: ctx.now });
    }
  }
  return seeded;
}

export const onboardingCompose = defineCommand({
  name: 'onboarding.compose',
  summary: 'Write the draft site from what was confirmed, and seed the studio’s services.',
  input: z.strictObject({
    runId: z.uuid(),
    /** The words a model wrote, or `null` if it wrote none. They are checked here before any is used. */
    copy: copySchema.nullable(),
    /** Why there is no copy, when there is none. */
    noCopyBecause: z.enum(['refused', 'over_budget']).nullable(),
    /** The studio's Google rating, as Google answered it. */
    rating: z
      .strictObject({ value: z.number().min(1).max(5), count: z.int().min(1).max(10_000_000) })
      .nullable(),
    /** Photographs the job brought over from the old site. */
    pictureIds: z.array(z.uuid()).max(READER.maxPictures),
    /** The palette nearest to the old site's colours, if the reader found any. */
    palette: z.enum(PALETTE_NAMES).nullable(),
  }),
  output: z.strictObject({
    runId: z.uuid(),
    pages: z.array(z.strictObject({ path: z.string(), title: z.string() })),
    copyWritten: z.boolean(),
  }),
  permission: 'onboarding:work',
  effect: 'write',
  // The audit entry says what went in, not the words: those are in the page versions.
  redact: ({ runId, copy, rating, pictureIds, palette }) => ({
    runId,
    copy: copy !== null,
    rating: rating !== null,
    pictures: pictureIds.length,
    palette,
  }),
  async handler(ctx, input) {
    const run = await runUnderWay(ctx.tx, input.runId);
    const stored = siteFactsSchema.safeParse(run.facts);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (!stored.success || studio === undefined) throw new CommandError('conflict', 'no_facts');
    const facts = stored.data;

    // The second guard: copy that claims more than the facts is thrown away whole.
    let copy: SiteCopy | null = null;
    let noCopy: 'invented' | 'refused' | 'over_budget' | null = input.noCopyBecause ?? 'refused';
    if (input.copy !== null) {
      const checked = checkCopy(input.copy, copyInputFrom(facts, studio.name));
      copy = checked.ok ? checked.copy : null;
      noCopy = checked.ok ? null : 'invented';
    }

    // A photograph is placed only if it is this studio's, ready, and described.
    const pictures: DraftPicture[] = [];
    for (const assetId of input.pictureIds) {
      const asset = await queries.media.findAsset(ctx.tx, assetId);
      if (
        asset === undefined ||
        asset.status !== 'ready' ||
        asset.deletedAt !== null ||
        asset.alt === null ||
        asset.width === null ||
        asset.height === null
      ) {
        continue;
      }
      pictures.push({
        ref: asset.publicId,
        alt: asset.alt,
        width: asset.width,
        height: asset.height,
      });
    }

    const pages = draftSite({
      facts,
      copy,
      studioName: studio.name,
      pictures,
      rating: input.rating,
    });
    for (const page of pages) await writeDraft(ctx, page);
    const seeded = await seedOffer(ctx, facts, studio.defaultLocale);

    // The old site's colours choose a palette only for a studio that has not chosen a look itself.
    if (input.palette !== null && (await queries.site.findSiteSettings(ctx.tx)) === undefined) {
      await queries.site.saveSiteLook(ctx.tx, {
        studioId: ctx.studioId,
        layout: DEFAULT_LOOK.layout,
        palette: input.palette,
        now: ctx.now,
      });
    }

    const drafted = pages.map(({ path, document }) => ({ path, title: document.title }));
    const prices = facts.services.reduce((sum, service) => sum + service.prices.length, 0);
    // What the first guard left out was written to the feed when it happened.
    const feed = await queries.onboarding.listEvents(ctx.tx, run.id);
    const leftOut = feed
      .filter((event) => event.code === 'left_out')
      .flatMap((event) => Object.values(event.facts as Record<string, unknown>))
      .reduce<number>((sum, count) => sum + (typeof count === 'number' ? count : 0), 0);
    const summary: RunSummary = {
      pagesRead: (await queries.onboarding.listReadPages(ctx.tx, run.id)).length,
      services: facts.services.length,
      prices,
      pictures: pictures.length,
      leftOut,
      draftPages: drafted,
      rating:
        input.rating === null
          ? null
          : { value: input.rating.value.toFixed(1), count: input.rating.count },
      copyWritten: copy !== null,
    };
    await note(ctx, run.id, { code: 'copy', facts: { written: copy !== null, reason: noCopy } });
    await note(ctx, run.id, { code: 'draft', facts: { pages: pages.length, services: seeded } });
    await queries.onboarding.advanceRun(ctx.tx, run.id, { status: 'ready', summary }, ctx.now);
    ctx.entity('onboarding_run', run.id);
    return { runId: run.id, pages: drafted, copyWritten: copy !== null };
  },
});
